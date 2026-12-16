import { createState } from './board.js';
import { PLAYER_A, PLAYER_B } from './cell.js';
import { handleIntent, tick } from './referee.js';
import { chooseMove } from './bot.js';

// Partida de práctica contra el bot, entera en el navegador: sin Supabase ni
// red. El propio navegador hace de árbitro para los dos (referee.js), reparte
// fichas y mueve al bot cada cierto tiempo. Tiene la misma interfaz que
// net/match.js (start, move, view, onChange, destroy), así la vista del
// tablero sirve para las dos. Las partidas de práctica no se guardan.

export const PRACTICE_TICK_MS = 100;
export const PRACTICE_COUNTDOWN_MS = 5_000;
/** Tiempo entre dos movimientos del bot. Más bajo = bot más rápido y difícil. */
export const BOT_EVERY_MS = 1_500;
export const BOT_NAME = 'Michibot';

/**
 * @param {object} options
 * @param {number} options.seed         semilla del azar de la partida
 * @param {Function} options.now        hora en ms (Date.now en el navegador)
 * @param {number} options.botEveryMs   cada cuánto mueve el bot
 * @param {Uint8Array} [options.cells]  tablero inicial (para los tests); por defecto, el normal
 */
export function createPractice({ seed, now = () => Date.now(), botEveryMs = BOT_EVERY_MS, cells }) {
  let state = null;
  let botSeed = (seed ^ 0x5bd1e995) >>> 0; // semilla propia del bot, distinta de la del tablero
  let nextBotAt = 0;
  let timer = null;
  const listeners = new Set();

  const emit = (type, detail) => listeners.forEach((fn) => fn(type, detail));

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  /** Aplica lo que devuelve el árbitro y avisa a la vista. */
  function applyResult(r) {
    state = r.state;
    for (const { event, payload } of r.messages) emit(event, payload);
    if (state.status === 'finished') {
      stop();
      emit('end', state.result);
    }
  }

  function botTurn(t) {
    nextBotAt = t + botEveryMs;
    const choice = chooseMove(state, PLAYER_B, t, botSeed);
    botSeed = choice.seed;
    if (choice.move) applyResult(handleIntent(state, { p: PLAYER_B, ...choice.move, baseV: state.version }, t));
  }

  function onTick() {
    const t = now();
    const r = tick(state, t);
    if (r.messages.length > 0) applyResult(r);
    if (state.status === 'playing' && t >= nextBotAt) botTurn(t);
  }

  function phase() {
    if (!state) return 'waiting';
    if (state.status === 'finished') return 'finished';
    return now() < state.startedAt ? 'countdown' : 'playing';
  }

  const api = {
    role: 'host',
    player: PLAYER_A,

    start() {
      state = createState({ seed, startedAt: now() + PRACTICE_COUNTDOWN_MS, ...(cells && { cells }) });
      nextBotAt = state.startedAt + botEveryMs;
      timer = setInterval(onTick, PRACTICE_TICK_MS);
      emit('sync');
      return api;
    },

    /** Movimiento del jugador. Devuelve { ok } o { ok: false, reason }. */
    move(from, dir) {
      if (!state || state.status !== 'playing') return { ok: false, reason: 'not-playing' };
      const r = handleIntent(state, { p: PLAYER_A, from, dir, baseV: state.version }, now());
      const [first] = r.messages;
      if (first.event === 'reject') return { ok: false, reason: first.payload.reason };
      applyResult(r);
      return { ok: true };
    },

    view() {
      return { phase: phase(), state, role: 'host', player: PLAYER_A, opponentPresent: true, opponentName: BOT_NAME, now: now() };
    },

    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    destroy() {
      stop();
      listeners.clear();
    },
  };
  return api;
}
