import { createState, toBase64, NEUTRAL_EVERY_MS, OWN_EVERY_MS } from '../game/board.js';
import { PLAYER_A, PLAYER_B } from '../game/cell.js';
import { applyMove, COOLDOWN_MS } from '../game/rules.js';
import { applyDelta } from '../game/delta.js';
import { finish, forfeit, handleIntent, tick } from '../game/referee.js';
import { predict } from '../game/prediction.js';
import { fromSnapshot, toSnapshot } from '../game/snapshot.js';
import { createLatency, MAX_DELAY_MS, PING_EVERY_MS } from './latency.js';

// Coordina una partida entre los dos navegadores por el canal de Realtime.
//
// Anfitrión (jugador A): es el árbitro. Empieza la partida cuando llega el
// invitado, valida las intenciones con referee.js, hace los repartos de fichas
// cada 100 ms, difunde los deltas y guarda la partida en Supabase cada 5 s.
//
// Invitado (jugador B): envía intenciones, pinta su predicción al momento y
// aplica los deltas del árbitro. Si le falta una versión, pide una foto (sync).
//
// Mensajes del canal (broadcast):
//   hello  { role, user, name }        «estoy aquí»: pide la foto si no la tiene
//   sync   { role, snap, hostNow }     foto completa del estado y hora del árbitro
//   intent { p, from, dir, baseV }     movimiento del invitado
//   delta  / reject                    respuestas del árbitro (ver referee.js)
//   ping / pong { t }                  medida de la latencia (ver latency.js)
//
// Igualdad entre los dos: el árbitro está en el navegador del anfitrión, así
// que sin más sus jugadas llegarían al instante y vería el tablero antes que el
// invitado. Por eso, con el retraso de un sentido medido con ping y pong, el
// anfitrión juega como si también estuviera lejos: sus jugadas se aplican ese
// tiempo después (mientras tanto las ve como predicción, igual que el invitado)
// y ve el tablero, y recibe los avisos para la interfaz, con ese mismo retraso.
//
// Los dos relojes no coinciden. El estado siempre usa la hora del anfitrión y
// el invitado la estima con la diferencia que mide al recibir la foto.

export const TICK_MS = 100;
export const SAVE_EVERY_MS = 5_000;
export const ABANDON_MS = 15_000;
export const COUNTDOWN_MS = 5_000;

/** Semilla nueva para un anfitrión que se recupera, para no repetir los repartos. */
const reseed = (seed, version) => (seed ^ Math.imul(version, 0x9e3779b1)) >>> 0;

/**
 * @param {object} options
 * @param {object} options.game     fila de games (id, host_id, guest_id, seed, duration_ms, status)
 * @param {string} options.me       id del usuario
 * @param {string} options.name     nombre del usuario, para que el rival lo vea
 * @param {object} options.channel  canal de realtime.js (o uno falso en los tests)
 * @param {object} options.games    gamesApi
 * @param {Function} options.now    hora en ms (Date.now en el navegador)
 */
export function createMatch({ game, me, name, channel, games, now = () => Date.now() }) {
  const role = game.host_id === me ? 'host' : 'guest';
  const player = role === 'host' ? PLAYER_A : PLAYER_B;
  const opponent = role === 'host' ? PLAYER_B : PLAYER_A;
  // Si la partida ya estaba en juego al entrar el anfitrión, es que ha recargado:
  // no empieza otra, pide la foto al invitado.
  const recovering = role === 'host' && game.status === 'playing';

  let opponentId = role === 'host' ? game.guest_id : game.host_id;
  let opponentName = null;
  let confirmed = null;
  let pending = [];
  let offset = 0;
  let lastInputAt = -Infinity;
  let opponentPresent = false;
  let absentSince = null;
  let unsaved = [];
  let ended = false;
  let timers = [];
  const listeners = new Set();
  // Igualdad (solo el anfitrión): latencia medida, estados confirmados con su
  // hora para poder ver el pasado, jugadas propias aún no vistas y temporizadores
  // de un solo uso (jugadas y avisos retrasados).
  const latency = createLatency();
  let lastPingAt = -Infinity;
  let history = [];
  let mine = [];
  let lastSeenAt = 0;
  const later = new Set();
  const unsubscribe = [];

  const hostNow = () => now() + offset;
  const emit = (type, detail) => listeners.forEach((fn) => fn(type, detail));
  const sayHello = () => channel.send('hello', { role, user: me, name });
  const sendSync = () => channel.send('sync', { role, snap: toSnapshot(confirmed), hostNow: hostNow() });

  function phase() {
    if (!confirmed) return 'waiting';
    if (confirmed.status === 'finished') return 'finished';
    return hostNow() < confirmed.startedAt ? 'countdown' : 'playing';
  }

  /** Ejecuta `fn` dentro de `ms`; se cancela al parar los temporizadores. */
  function after(ms, fn) {
    const id = setTimeout(() => {
      later.delete(id);
      fn();
    }, ms);
    later.add(id);
  }

  /** Último estado confirmado a la hora `t` (o el más antiguo que se guarda). */
  function stateAt(t) {
    let found = history[0][1];
    for (const [time, state] of history) {
      if (time > t) break;
      found = state;
    }
    return found;
  }

  /** Guarda el estado confirmado con su hora y olvida los que ya no se pueden ver. */
  function remember() {
    if (role !== 'host') return;
    const t = hostNow();
    history.push([t, confirmed]);
    while (history.length > 1 && history[1][0] <= t - MAX_DELAY_MS - TICK_MS) history.shift();
  }

  /** El anfitrión ve el tablero con el retraso medido, más sus jugadas pendientes. */
  function hostView() {
    const d = latency.delay();
    const viewAt = hostNow() - d;
    const visible = mine.filter((m) => !(m.done && m.appliedAt <= viewAt));
    const base = d === 0 ? confirmed : stateAt(viewAt);
    return visible.length === 0 ? base : predict(base, visible, player, hostNow());
  }

  /** Lo que se dibuja: el invitado, su predicción; el anfitrión, su vista retrasada. Al acabar, lo confirmado. */
  function display() {
    if (!confirmed || confirmed.status === 'finished') return confirmed;
    return role === 'guest' ? predict(confirmed, pending, player, hostNow()) : hostView();
  }

  /**
   * Aviso del árbitro para la interfaz del anfitrión: llega con el retraso, a la
   * vez que se ve en el tablero. (El invitado nunca mide latencia: su retraso es 0.)
   */
  function emitSeen(type, detail) {
    const d = latency.delay();
    if (d === 0) return emit(type, detail);
    lastSeenAt = Math.max(now() + d, lastSeenAt); // sin adelantar a un aviso anterior
    after(lastSeenAt - now(), () => emit(type, detail));
  }

  // --- Guardado en Supabase -------------------------------------------------

  async function saveMoves() {
    if (unsaved.length === 0) return;
    const batch = unsaved;
    unsaved = [];
    try {
      await games.saveMoves(game.id, batch);
    } catch (err) {
      unsaved = [...batch, ...unsaved];
      throw err;
    }
  }

  async function saveSnapshot() {
    await saveMoves();
    await games.saveSnapshot(game.id, { board: toBase64(confirmed.cells), version: confirmed.version, scores: confirmed.scores });
  }

  function winnerId(winner) {
    if (winner === PLAYER_A) return game.host_id;
    if (winner === PLAYER_B) return role === 'host' ? opponentId : me;
    return null;
  }

  /**
   * Fin de la partida: para los temporizadores y, si toca, guarda el resultado.
   * Solo se llega una vez: después de `ended` se ignoran mensajes y movimientos.
   */
  async function finalize(writes) {
    ended = true;
    stopTimers();
    emit('end', confirmed.result);
    if (!writes) return;
    try {
      await saveMoves();
      await games.finishGame(game.id, {
        status: confirmed.result.reason === 'abandon' ? 'abandoned' : 'finished',
        winnerId: winnerId(confirmed.result.winner),
        board: toBase64(confirmed.cells),
        version: confirmed.version,
        scores: confirmed.scores,
        endedAt: new Date(now()).toISOString(),
      });
      emit('saved');
    } catch (err) {
      emit('error', err);
    }
  }

  // --- Temporizadores --------------------------------------------------------

  function startTimers() {
    if (timers.length > 0) return;
    timers.push(setInterval(onTick, TICK_MS));
    if (role === 'host') timers.push(setInterval(() => saveSnapshot().catch((err) => emit('error', err)), SAVE_EVERY_MS));
  }

  function stopTimers() {
    timers.forEach(clearInterval);
    timers = [];
    later.forEach(clearTimeout);
    later.clear();
  }

  function onTick() {
    if (absentSince !== null && now() - absentSince >= ABANDON_MS) {
      abandon();
      return;
    }
    if (role === 'host') {
      if (now() - lastPingAt >= PING_EVERY_MS) {
        lastPingAt = now();
        channel.send('ping', { t: lastPingAt });
      }
      const r = tick(confirmed, hostNow());
      if (r.messages.length > 0) applyResult(r);
    }
  }

  /** El rival lleva 15 s desconectado: gana quien sigue aquí. */
  function abandon() {
    if (role === 'host') {
      applyResult(forfeit(confirmed, opponent));
      return;
    }
    confirmed = finish(confirmed, { winner: player, reason: 'abandon' }).state;
    finalize(true);
  }

  // --- Árbitro (anfitrión) ---------------------------------------------------

  /** Aplica lo que devuelve referee.js y difunde sus mensajes. */
  function applyResult(r) {
    confirmed = r.state;
    remember();
    for (const { event, payload } of r.messages) {
      channel.send(event, payload);
      if (event === 'delta') unsaved.push(payload);
      emitSeen(event, payload);
    }
    if (confirmed.status === 'finished') finalize(true);
  }

  /** Jugada propia del anfitrión que llega al árbitro tras el retraso. */
  function applyOwn(entry) {
    entry.done = true;
    entry.appliedAt = hostNow();
    applyResult(handleIntent(confirmed, { p: player, from: entry.from, dir: entry.dir, baseV: confirmed.version }, entry.appliedAt));
  }

  function begin(state) {
    confirmed = state;
    remember();
    if (!opponentPresent && absentSince === null) absentSince = now();
    startTimers();
  }

  function startGame() {
    begin(createState({ seed: game.seed, startedAt: now() + COUNTDOWN_MS, durationMs: game.duration_ms }));
    sendSync();
    emit('sync');
  }

  // --- Mensajes del canal ----------------------------------------------------

  function onHello(msg) {
    if (msg.role === role) return;
    opponentId = msg.user;
    opponentName = msg.name;
    if (confirmed) sendSync();
    else if (role === 'host' && !recovering) startGame();
    emit('hello', msg);
  }

  function onSync({ role: from, snap, hostNow: sentAt }) {
    if (from === role || ended) return;
    const state = fromSnapshot(snap);
    if (role === 'guest') {
      offset = sentAt - now();
      pending = [];
      begin(state);
    } else if (recovering && !confirmed) {
      // El anfitrión recupera la partida desde la foto del invitado. Los
      // repartos siguen desde ahora, sin adelantarse a la cuenta atrás.
      const base = Math.max(now(), state.startedAt);
      begin({ ...state, nextNeutralAt: base + NEUTRAL_EVERY_MS, nextOwnAt: base + OWN_EVERY_MS, seed: reseed(state.seed, state.version) });
    } else return;
    emit('sync');
    if (confirmed.status === 'finished') finalize(false);
  }

  function onIntent(intent) {
    if (role !== 'host' || !confirmed || ended) return;
    applyResult(handleIntent(confirmed, intent, hostNow()));
  }

  function onDelta(delta) {
    if (role !== 'guest' || !confirmed || ended) return;
    const r = applyDelta(confirmed, delta);
    if (!r.ok) {
      if (r.reason === 'gap') sayHello();
      return;
    }
    confirmed = r.state;
    if (delta.t === 'move' && delta.p === player) pending.shift();
    emit('delta', delta);
    if (confirmed.status === 'finished') finalize(false);
  }

  /** El invitado devuelve el ping tal cual. */
  function onPing(msg) {
    if (role === 'guest') channel.send('pong', msg);
  }

  /** El anfitrión mide la ida y vuelta con su propio reloj. */
  function onPong(msg) {
    if (role === 'host') latency.add(now() - msg.t);
  }

  function onReject(payload) {
    if (role !== 'guest' || payload.p !== player) return;
    pending.shift();
    emit('reject', payload);
  }

  function onPresence(state) {
    opponentPresent = Object.keys(state).some((key) => key !== me);
    if (opponentPresent) {
      absentSince = null;
      if (!confirmed) sayHello();
    } else if (confirmed && absentSince === null) {
      absentSince = now();
    }
    emit('presence', opponentPresent);
  }

  // --- API para la interfaz --------------------------------------------------

  /** Mueve una ficha propia. Devuelve { ok } o { ok: false, reason }. */
  function move(from, dir) {
    if (!confirmed || ended) return { ok: false, reason: 'not-playing' };
    const t = hostNow();
    const d = role === 'host' ? latency.delay() : 0;
    if (role === 'host' && d === 0) {
      const r = handleIntent(confirmed, { p: player, from, dir, baseV: confirmed.version }, t);
      const [first] = r.messages;
      if (first.event === 'reject') return { ok: false, reason: first.payload.reason };
      applyResult(r);
      return { ok: true };
    }
    if (t - lastInputAt < COOLDOWN_MS) return { ok: false, reason: 'cooldown' };
    if (role === 'host') {
      // Igualdad: la jugada se ve al momento, pero el árbitro la aplica tras el retraso.
      const r = applyMove(display(), player, from, dir, t);
      if (!r.ok) return r;
      lastInputAt = t;
      const entry = { from, dir, done: false, appliedAt: Infinity };
      mine = [...mine.filter((m) => !m.done || m.appliedAt > t - MAX_DELAY_MS), entry];
      after(d, () => applyOwn(entry));
      emit('predict', { from, dir });
      return { ok: true };
    }
    const r = applyMove(display(), player, from, dir, t);
    if (!r.ok) return r;
    pending.push({ from, dir });
    lastInputAt = t;
    channel.send('intent', { p: player, from, dir, baseV: confirmed.version });
    emit('predict', { from, dir });
    return { ok: true };
  }

  const api = {
    role,
    player,

    start() {
      unsubscribe.push(
        channel.on('hello', onHello),
        channel.on('sync', onSync),
        channel.on('intent', onIntent),
        channel.on('delta', onDelta),
        channel.on('reject', onReject),
        channel.on('ping', onPing),
        channel.on('pong', onPong),
        channel.onPresence(onPresence),
      );
      channel.track({ role, user: me, name });
      channel.join();
      sayHello();
      return api;
    },

    /** Avisa de cualquier cambio: (tipo, detalle). Devuelve cómo dejar de escuchar. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    view() {
      return { phase: phase(), state: display(), role, player, opponentPresent, opponentName, now: hostNow() };
    },

    move,

    destroy() {
      stopTimers();
      unsubscribe.forEach((fn) => fn());
      listeners.clear();
      channel.leave();
    },
  };
  return api;
}
