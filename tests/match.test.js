import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createMatch, TICK_MS, SAVE_EVERY_MS, ABANDON_MS, COUNTDOWN_MS } from '../src/net/match.js';
import { fromRows, toBase64, NEUTRAL_EVERY_MS, OWN_EVERY_MS } from '../src/game/board.js';
import { cell, PLAYER_A, PLAYER_B } from '../src/game/cell.js';
import { toSnapshot } from '../src/game/snapshot.js';
import { PING_EVERY_MS } from '../src/net/latency.js';

const T0 = 1_000_000;
const A = PLAYER_A;
const B = PLAYER_B;

/** Canal falso: guarda lo enviado y deja simular mensajes y Presence. */
function fakeChannel() {
  const handlers = new Map();
  const presenceFns = new Set();
  const ch = {
    sent: [],
    on: vi.fn((event, fn) => {
      handlers.set(event, fn);
      return () => handlers.delete(event);
    }),
    onPresence: vi.fn((fn) => {
      presenceFns.add(fn);
      return () => presenceFns.delete(fn);
    }),
    send: vi.fn((event, payload) => ch.sent.push({ event, payload })),
    track: vi.fn(),
    join: vi.fn(),
    leave: vi.fn(),
    receive: (event, payload) => handlers.get(event)?.(payload),
    presence: (state) => presenceFns.forEach((fn) => fn(state)),
    last: (event) => ch.sent.filter((m) => m.event === event).at(-1)?.payload,
    count: (event) => ch.sent.filter((m) => m.event === event).length,
    handlers,
    presenceFns,
  };
  return ch;
}

function fakeGames() {
  return {
    saveMoves: vi.fn(async () => null),
    saveSnapshot: vi.fn(async () => null),
    finishGame: vi.fn(async () => null),
  };
}

const waitingGame = { id: 'g1', host_id: 'h', guest_id: null, seed: 42, duration_ms: 180_000, status: 'waiting' };
const playingGame = { ...waitingGame, guest_id: 'g', status: 'playing' };

function setup({ me = 'h', game = waitingGame, name = me === 'h' ? 'Ana' : 'Bea' } = {}) {
  const channel = fakeChannel();
  const games = fakeGames();
  const events = [];
  const match = createMatch({ game, me, name, channel, games });
  match.onChange((type, detail) => events.push({ type, detail }));
  return { channel, games, events, match, types: () => events.map((e) => e.type) };
}

/** Presence con los dos jugadores (o solo con `me` si alone). */
const presence = (...keys) => Object.fromEntries(keys.map((k) => [k, { metas: [{ phx_ref: k }] }]));

/** Foto de un estado dibujado con fromRows que empieza ya (sin cuenta atrás). */
function snapOf(rows, extra = {}) {
  return toSnapshot({ ...fromRows(rows, { startedAt: Date.now(), seed: 5 }), ...extra });
}

/** Anfitrión que ha recargado y recupera el estado `rows` desde la foto del invitado. */
function recoveredHost(rows, extra) {
  const t = setup({ game: playingGame });
  t.match.start();
  t.channel.presence(presence('h', 'g'));
  t.channel.receive('sync', { role: 'guest', snap: snapOf(rows, extra), hostNow: 0 });
  return t;
}

/** Invitado que ya ha recibido la foto `rows` del anfitrión, con su reloj adelantado `skew` ms. */
function syncedGuest(rows, { skew = 0, extra } = {}) {
  const t = setup({ me: 'g', game: playingGame });
  t.match.start();
  t.channel.presence(presence('h', 'g'));
  t.channel.receive('sync', { role: 'host', snap: snapOf(rows, extra), hostNow: Date.now() + skew });
  return t;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

describe('createMatch: arranque', () => {
  it('el creador de la partida es el anfitrión (jugador A) y el otro el invitado (B)', () => {
    expect(setup().match.role).toBe('host');
    expect(setup().match.player).toBe(A);
    expect(setup({ me: 'g', game: playingGame }).match.role).toBe('guest');
    expect(setup({ me: 'g', game: playingGame }).match.player).toBe(B);
  });

  it('start escucha los mensajes, se anuncia en Presence, se une y saluda', () => {
    const { channel, match } = setup();
    expect(match.start()).toBe(match);
    expect([...channel.handlers.keys()]).toEqual(['hello', 'sync', 'intent', 'delta', 'reject', 'ping', 'pong']);
    expect(channel.presenceFns.size).toBe(1);
    expect(channel.track).toHaveBeenCalledWith({ role: 'host', user: 'h', name: 'Ana' });
    expect(channel.join).toHaveBeenCalled();
    expect(channel.last('hello')).toEqual({ role: 'host', user: 'h', name: 'Ana' });
  });

  it('antes de empezar está esperando y no se puede mover', () => {
    const { match } = setup();
    match.start();
    expect(match.view()).toEqual({
      phase: 'waiting', state: null, role: 'host', player: A, opponentPresent: false, opponentName: null, now: T0,
    });
    expect(match.move(0, 'R')).toEqual({ ok: false, reason: 'not-playing' });
  });
});

describe('createMatch: anfitrión', () => {
  it('empieza la partida cuando saluda el invitado y le manda la foto', () => {
    const { channel, match, types } = setup();
    match.start();
    channel.receive('hello', { role: 'guest', user: 'g', name: 'Bea' });
    const sync = channel.last('sync');
    expect(sync.role).toBe('host');
    expect(sync.hostNow).toBe(T0);
    expect(sync.snap.startedAt).toBe(T0 + COUNTDOWN_MS);
    expect(sync.snap.seed).toBe(42);
    expect(sync.snap.version).toBe(0);
    expect(match.view().phase).toBe('countdown');
    expect(match.view().opponentName).toBe('Bea');
    expect(types()).toEqual(['sync', 'hello']);
    vi.advanceTimersByTime(COUNTDOWN_MS);
    expect(match.view().phase).toBe('playing');
  });

  it('ignora los saludos de su propio papel', () => {
    const { channel, match } = setup();
    match.start();
    channel.receive('hello', { role: 'host', user: 'otro' });
    expect(channel.count('sync')).toBe(0);
    expect(match.view().phase).toBe('waiting');
  });

  it('si ya ha empezado, contesta a un saludo con la foto actual (el invitado ha recargado)', () => {
    const { channel, match } = setup();
    match.start();
    channel.receive('hello', { role: 'guest', user: 'g', name: 'Bea' });
    channel.receive('hello', { role: 'guest', user: 'g', name: 'Bea' });
    expect(channel.count('sync')).toBe(2);
    match.destroy();
  });

  it('ignora fotos si no se está recuperando', () => {
    const { channel, match } = setup();
    match.start();
    channel.receive('sync', { role: 'guest', snap: snapOf(['A2 .', '. .']), hostNow: 0 });
    expect(match.view().phase).toBe('waiting');
    channel.receive('sync', { role: 'host', snap: snapOf(['A2 .', '. .']), hostNow: 0 });
    expect(match.view().phase).toBe('waiting');
  });

  it('mueve sus fichas al momento y difunde el delta', () => {
    const t = recoveredHost(['A2 . .', '. . .', '. . B2']);
    expect(t.match.move(0, 'R')).toEqual({ ok: true });
    const delta = t.channel.last('delta');
    expect(delta).toMatchObject({ v: 1, t: 'move', p: A, m: [0, 'R'] });
    expect(t.match.view().state.cells[2]).toBe(cell(A, 1));
    expect(t.types()).toContain('delta');
  });

  it('si su movimiento no vale, devuelve el motivo y no envía nada', () => {
    const t = recoveredHost(['A2 . .', '. . .', '. . B2']);
    expect(t.match.move(8, 'R')).toEqual({ ok: false, reason: 'not-yours' });
    expect(t.channel.count('reject')).toBe(0);
    expect(t.channel.count('delta')).toBe(0);
  });

  it('valida las intenciones del invitado: delta si vale, reject si no', () => {
    const t = recoveredHost(['A2 . .', '. . .', '. . B2']);
    t.channel.receive('intent', { p: B, from: 8, dir: 'L', baseV: 0 });
    expect(t.channel.last('delta')).toMatchObject({ v: 1, p: B, m: [8, 'L'] });
    t.channel.receive('intent', { p: B, from: 0, dir: 'D', baseV: 1 });
    expect(t.channel.last('reject')).toEqual({ p: B, baseV: 1, reason: 'not-yours' });
  });

  it('ignora intenciones antes de empezar', () => {
    const { channel, match } = setup();
    match.start();
    channel.receive('intent', { p: B, from: 63, dir: 'L', baseV: 0 });
    expect(channel.count('delta') + channel.count('reject')).toBe(0);
  });

  it('reparte fichas con el paso del tiempo y difunde cada reparto', () => {
    const { channel, match } = setup();
    match.start();
    channel.presence(presence('h', 'g'));
    channel.receive('hello', { role: 'guest', user: 'g', name: 'Bea' });
    vi.advanceTimersByTime(COUNTDOWN_MS + NEUTRAL_EVERY_MS - TICK_MS);
    expect(channel.count('delta')).toBe(0);
    vi.advanceTimersByTime(TICK_MS);
    expect(channel.last('delta')).toMatchObject({ v: 1, t: 'spawn', p: 0 });
    match.destroy();
  });

  it('guarda el registro y la foto cada 5 s', async () => {
    const t = recoveredHost(['A2 . .', '. . .', '. . B2']);
    t.match.move(0, 'R');
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS);
    expect(t.games.saveMoves).toHaveBeenCalledTimes(1);
    const [id, batch] = t.games.saveMoves.mock.calls[0];
    expect(id).toBe('g1');
    expect(batch[0]).toMatchObject({ v: 1, t: 'move' });
    // La foto corresponde a la última jugada del lote guardado.
    const [snapId, snap] = t.games.saveSnapshot.mock.calls[0];
    expect(snapId).toBe('g1');
    expect(snap.version).toBe(batch.at(-1).v);
    expect(snap.scores).toEqual(batch.at(-1).s);
    expect(snap.board).toMatch(/^[A-Za-z0-9+/]+=*$/);
    // En el siguiente guardado ya no repite las jugadas guardadas.
    const saved = batch.length;
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS);
    const second = t.games.saveMoves.mock.calls[1]?.[1] ?? [];
    expect(second.some((d) => d.v <= saved)).toBe(false);
    t.match.destroy();
  });

  it('si falla el guardado, avisa y reintenta esas jugadas la vez siguiente', async () => {
    const t = recoveredHost(['A2 . .', '. . .', '. . B2']);
    t.games.saveMoves.mockRejectedValueOnce(new Error('sin red'));
    t.match.move(0, 'R');
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS);
    expect(t.events.find((e) => e.type === 'error').detail.message).toBe('sin red');
    expect(t.games.saveSnapshot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS);
    expect(t.games.saveMoves.mock.calls[1][1][0]).toMatchObject({ v: 1, t: 'move' });
    t.match.destroy();
  });
});

describe('createMatch: anfitrión que recarga la página', () => {
  it('no empieza otra partida: pide la foto y la adopta', () => {
    const t = setup({ game: playingGame });
    t.match.start();
    t.channel.receive('hello', { role: 'guest', user: 'g', name: 'Bea' });
    expect(t.channel.count('sync')).toBe(0);
    t.channel.receive('sync', { role: 'guest', snap: snapOf(['A2 .', '. B2'], { version: 7, seed: 5 }), hostNow: 0 });
    const { state } = t.match.view();
    expect(state.version).toBe(7);
    expect(state.nextNeutralAt).toBe(T0 + NEUTRAL_EVERY_MS);
    expect(state.nextOwnAt).toBe(T0 + OWN_EVERY_MS);
    expect(state.seed).not.toBe(5);
    expect(t.types()).toContain('sync');
    t.match.destroy();
  });

  it('si la cuenta atrás no ha acabado, los repartos esperan a que empiece', () => {
    const t = setup({ game: playingGame });
    t.match.start();
    t.channel.receive('sync', { role: 'guest', snap: snapOf(['A2 .', '. B2'], { startedAt: T0 + 2000 }), hostNow: 0 });
    expect(t.match.view().state.nextNeutralAt).toBe(T0 + 2000 + NEUTRAL_EVERY_MS);
    t.match.destroy();
  });

  it('solo adopta la primera foto', () => {
    const t = recoveredHost(['A2 .', '. B2']);
    t.channel.receive('sync', { role: 'guest', snap: snapOf(['. .', '. B2'], { version: 9 }), hostNow: 0 });
    expect(t.match.view().state.version).toBe(0);
    t.match.destroy();
  });

  it('si la partida ya había acabado, la da por terminada sin volver a guardarla', () => {
    const t = recoveredHost(['A2 .', '. B2'], { status: 'finished', result: { winner: B, reason: 'abandon' } });
    expect(t.match.view().phase).toBe('finished');
    expect(t.types()).toContain('end');
    expect(t.games.finishGame).not.toHaveBeenCalled();
  });
});

describe('createMatch: final de la partida (anfitrión)', () => {
  it('al acabar el tiempo difunde el final y guarda el resultado', async () => {
    const t = recoveredHost(['A2 A2 .', '. . .', '. . B2']);
    t.match.move(1, 'L'); // A suma 4 puntos
    await vi.advanceTimersByTimeAsync(180_000);
    expect(t.channel.last('delta')).toMatchObject({ t: 'end', w: A, r: 'time' });
    expect(t.match.view().phase).toBe('finished');
    expect(t.games.finishGame).toHaveBeenCalledWith('g1', expect.objectContaining({
      status: 'finished', winnerId: 'h', scores: [4, 0],
    }));
    const args = t.games.finishGame.mock.calls[0][1];
    expect(args.version).toBe(t.match.view().state.version);
    expect(args.board).toBe(toBase64(t.match.view().state.cells));
    expect(typeof args.endedAt).toBe('string');
    expect(t.types()).toContain('end');
    expect(t.types()).toContain('saved');
    // Después del final no se aceptan más movimientos ni intenciones.
    expect(t.match.move(0, 'D')).toEqual({ ok: false, reason: 'not-playing' });
    const sent = t.channel.sent.length;
    t.channel.receive('intent', { p: B, from: 8, dir: 'U', baseV: 99 });
    expect(t.channel.sent.length).toBe(sent);
  });

  it('un empate por tiempo se guarda sin ganador', async () => {
    // Tablero lleno de neutrales: no aparece nada y los dos quedan igual.
    const t = recoveredHost(['A2 N4 N4', 'N4 N4 N4', 'N4 N4 B2']);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(t.channel.last('delta')).toMatchObject({ t: 'end', w: 0, r: 'time' });
    expect(t.games.finishGame.mock.calls[0][1].winnerId).toBeNull();
  });

  it('formar un 1024 gana al instante: el anfitrión o el invitado', async () => {
    const host = recoveredHost(['A512 A512 .', '. . .', '. . B2']);
    host.match.move(1, 'L');
    await flush();
    expect(host.channel.last('delta')).toMatchObject({ t: 'end', w: A, r: 'tile' });
    expect(host.games.finishGame.mock.calls[0][1].winnerId).toBe('h');

    const guestWins = recoveredHost(['A2 . .', '. . .', '. B512 B512']);
    guestWins.channel.receive('intent', { p: B, from: 8, dir: 'L', baseV: 0 });
    await flush();
    expect(guestWins.games.finishGame.mock.calls[0][1].winnerId).toBe('g');
  });

  it('si falla el guardado del resultado, avisa del error', async () => {
    const t = recoveredHost(['A512 A512 .', '. . .', '. . B2']);
    t.games.finishGame.mockRejectedValueOnce(new Error('caído'));
    t.match.move(1, 'L');
    await flush();
    expect(t.events.at(-1)).toEqual({ type: 'error', detail: new Error('caído') });
  });
});

describe('createMatch: invitado', () => {
  it('al recibir la foto calcula la hora del anfitrión aunque su reloj vaya distinto', () => {
    const t = syncedGuest(['A2 .', '. B2'], { skew: 5000, extra: { startedAt: T0 + 5000 + 1000 } });
    expect(t.match.view().now).toBe(T0 + 5000);
    expect(t.match.view().phase).toBe('countdown');
    vi.advanceTimersByTime(1000);
    expect(t.match.view().phase).toBe('playing');
    expect(t.types()).toContain('sync');
    t.match.destroy();
  });

  it('ignora fotos de su propio papel y no hace de árbitro', () => {
    const t = setup({ me: 'g', game: playingGame });
    t.match.start();
    t.channel.receive('sync', { role: 'guest', snap: snapOf(['A2 .', '. B2']), hostNow: 0 });
    expect(t.match.view().phase).toBe('waiting');
    t.channel.receive('hello', { role: 'host', user: 'h', name: 'Ana' });
    expect(t.channel.count('sync')).toBe(0);
    t.channel.receive('intent', { p: A, from: 0, dir: 'R', baseV: 0 });
    expect(t.channel.count('delta')).toBe(0);
  });

  it('si tiene la foto, se la da al anfitrión que lo pide', () => {
    const t = syncedGuest(['A2 .', '. B2']);
    t.channel.receive('hello', { role: 'host', user: 'h', name: 'Ana' });
    expect(t.channel.last('sync')).toMatchObject({ role: 'guest', snap: { version: 0 } });
    t.match.destroy();
  });

  it('predice su movimiento al momento y envía la intención', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    expect(t.match.move(8, 'L')).toEqual({ ok: true });
    expect(t.channel.last('intent')).toEqual({ p: B, from: 8, dir: 'L', baseV: 0 });
    expect(t.match.view().state.cells[6]).toBe(cell(B, 1));
    expect(t.types()).toContain('predict');
    t.match.destroy();
  });

  it('respeta la pausa de 150 ms antes de enviar otra intención', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    t.match.move(8, 'L');
    expect(t.match.move(6, 'U')).toEqual({ ok: false, reason: 'cooldown' });
    vi.advanceTimersByTime(150);
    expect(t.match.move(6, 'U')).toEqual({ ok: true });
    t.match.destroy();
  });

  it('no envía movimientos que no valen', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    expect(t.match.move(0, 'R')).toEqual({ ok: false, reason: 'not-yours' });
    expect(t.channel.count('intent')).toBe(0);
    t.match.destroy();
  });

  it('el delta de su movimiento confirma la predicción', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    t.match.move(8, 'L');
    t.channel.receive('delta', { v: 1, t: 'move', p: B, m: [8, 'L'], c: [8, 0, 6, cell(B, 1)], s: [0, 0] });
    expect(t.match.view().state.version).toBe(1);
    expect(t.match.view().state.cells[6]).toBe(cell(B, 1));
    // Sin intenciones pendientes, puede volver a mover esa ficha tras la pausa.
    vi.advanceTimersByTime(150);
    expect(t.match.move(6, 'R')).toEqual({ ok: true });
    t.match.destroy();
  });

  it('los deltas del rival no quitan sus intenciones pendientes', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    t.match.move(8, 'L');
    t.channel.receive('delta', { v: 1, t: 'move', p: A, m: [0, 'R'], c: [0, 0, 2, cell(A, 1)], s: [0, 0] });
    expect(t.match.view().state.cells[6]).toBe(cell(B, 1)); // sigue la predicción
    expect(t.match.view().state.version).toBe(2);
    t.match.destroy();
  });

  it('si el árbitro rechaza su intención, deshace la predicción', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    t.match.move(8, 'L');
    t.channel.receive('reject', { p: B, baseV: 0, reason: 'cooldown' });
    expect(t.match.view().state.cells[8]).toBe(cell(B, 1));
    expect(t.events.at(-1)).toEqual({ type: 'reject', detail: { p: B, baseV: 0, reason: 'cooldown' } });
    t.match.destroy();
  });

  it('ignora rechazos de otro jugador (y el anfitrión no los recibe)', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    t.match.move(8, 'L');
    t.channel.receive('reject', { p: A, baseV: 0, reason: 'cooldown' });
    expect(t.match.view().state.cells[6]).toBe(cell(B, 1));
    t.match.destroy();
    const host = recoveredHost(['A2 .', '. B2']);
    host.channel.receive('reject', { p: B, baseV: 0, reason: 'x' });
    expect(host.types()).not.toContain('reject');
    host.match.destroy();
  });

  it('ignora deltas repetidos y, si le falta uno, pide la foto', () => {
    const t = syncedGuest(['A2 . .', '. . .', '. . B2']);
    const hellos = t.channel.count('hello');
    t.channel.receive('delta', { v: 0, t: 'spawn', p: 0, c: [], s: [0, 0] });
    expect(t.channel.count('hello')).toBe(hellos);
    t.channel.receive('delta', { v: 5, t: 'spawn', p: 0, c: [], s: [0, 0] });
    expect(t.channel.count('hello')).toBe(hellos + 1);
    expect(t.match.view().state.version).toBe(0);
    // La foto nueva reemplaza el estado sin duplicar los temporizadores.
    t.channel.receive('sync', { role: 'host', snap: snapOf(['A2 .', '. B2'], { version: 5 }), hostNow: Date.now() });
    expect(t.match.view().state.version).toBe(5);
    expect(vi.getTimerCount()).toBe(1);
    t.match.destroy();
  });

  it('ignora deltas antes de tener la foto', () => {
    const t = setup({ me: 'g', game: playingGame });
    t.match.start();
    t.channel.receive('delta', { v: 1, t: 'spawn', p: 0, c: [], s: [0, 0] });
    expect(t.match.view().state).toBeNull();
  });

  it('al llegar el delta final termina sin guardar nada (lo guarda el anfitrión)', async () => {
    const t = syncedGuest(['A2 .', '. B2']);
    t.channel.receive('delta', { v: 1, t: 'end', p: 0, c: [], s: [0, 0], w: A, r: 'time' });
    await flush();
    expect(t.match.view().phase).toBe('finished');
    expect(t.events.find((e) => e.type === 'end').detail).toEqual({ winner: A, reason: 'time' });
    expect(t.games.finishGame).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    // Ni deltas ni fotos posteriores cambian ya nada.
    t.channel.receive('delta', { v: 2, t: 'spawn', p: 0, c: [], s: [0, 0] });
    t.channel.receive('sync', { role: 'host', snap: snapOf(['A2 .', '. B2']), hostNow: 0 });
    expect(t.match.view().state.version).toBe(1);
  });

  it('si la foto llega ya terminada, termina sin guardar', () => {
    const t = syncedGuest(['A2 .', '. B2'], { extra: { status: 'finished', result: { winner: B, reason: 'tile' } } });
    expect(t.match.view().phase).toBe('finished');
    expect(t.games.finishGame).not.toHaveBeenCalled();
  });
});

describe('createMatch: Presence y abandono', () => {
  it('cuando aparece el rival y aún no hay partida, saluda otra vez', () => {
    const t = setup({ me: 'g', game: playingGame });
    t.match.start();
    t.channel.presence(presence('g'));
    expect(t.channel.count('hello')).toBe(1);
    t.channel.presence(presence('g', 'h'));
    expect(t.channel.count('hello')).toBe(2);
    expect(t.match.view().opponentPresent).toBe(true);
    expect(t.events.at(-1)).toEqual({ type: 'presence', detail: true });
  });

  it('el anfitrión gana si el invitado pasa 15 s desconectado', async () => {
    const t = recoveredHost(['A2 .', '. B2']);
    t.channel.presence(presence('h'));
    await vi.advanceTimersByTimeAsync(ABANDON_MS - TICK_MS);
    expect(t.match.view().phase).toBe('playing');
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(t.channel.last('delta')).toMatchObject({ t: 'end', w: A, r: 'abandon' });
    expect(t.games.finishGame).toHaveBeenCalledWith('g1', expect.objectContaining({ status: 'abandoned', winnerId: 'h' }));
  });

  it('si el rival vuelve antes de 15 s, la partida sigue', async () => {
    const t = recoveredHost(['A2 .', '. B2']);
    t.channel.presence(presence('h'));
    await vi.advanceTimersByTimeAsync(10_000);
    t.channel.presence(presence('h')); // otro aviso sin el rival no reinicia la cuenta
    t.channel.presence(presence('h', 'g'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.match.view().phase).toBe('playing');
    t.match.destroy();
  });

  it('si al empezar el rival aún no sale en Presence, empieza a contar', async () => {
    const t = setup({ game: playingGame });
    t.match.start();
    t.channel.receive('sync', { role: 'guest', snap: snapOf(['A2 .', '. B2']), hostNow: 0 });
    await vi.advanceTimersByTimeAsync(ABANDON_MS);
    expect(t.match.view().phase).toBe('finished');
  });

  it('el invitado gana y guarda el resultado si el anfitrión pasa 15 s desconectado', async () => {
    const t = syncedGuest(['A2 .', '. B2']);
    t.channel.presence(presence('g'));
    await vi.advanceTimersByTimeAsync(ABANDON_MS);
    expect(t.match.view().phase).toBe('finished');
    expect(t.match.view().state.result).toEqual({ winner: B, reason: 'abandon' });
    expect(t.games.finishGame).toHaveBeenCalledWith('g1', expect.objectContaining({ status: 'abandoned', winnerId: 'g' }));
  });
});

describe('createMatch: limpieza', () => {
  it('destroy para los temporizadores, deja de escuchar y sale del canal', () => {
    const t = recoveredHost(['A2 .', '. B2']);
    t.match.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(t.channel.handlers.size).toBe(0);
    expect(t.channel.presenceFns.size).toBe(0);
    expect(t.channel.leave).toHaveBeenCalled();
  });

  it('onChange devuelve cómo dejar de escuchar', () => {
    const { channel, match } = setup();
    const fn = vi.fn();
    const off = match.onChange(fn);
    off();
    match.start();
    channel.presence(presence('h', 'g'));
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('createMatch: anfitrión e invitado juntos', () => {
  /** Une dos canales falsos: lo que envía uno lo recibe el otro (como Broadcast con self = false). */
  function link(a, b) {
    a.send.mockImplementation((event, payload) => b.receive(event, structuredClone(payload)));
    b.send.mockImplementation((event, payload) => a.receive(event, structuredClone(payload)));
  }

  it('juegan una partida completa: inicio, movimientos de los dos y final por tiempo', async () => {
    const host = setup();
    const guest = setup({ me: 'g', game: playingGame });
    link(host.channel, guest.channel);
    host.match.start();
    host.channel.presence(presence('h', 'g'));
    guest.match.start(); // el saludo del invitado hace que el anfitrión empiece
    guest.channel.presence(presence('h', 'g'));

    expect(guest.match.view().phase).toBe('countdown');
    expect(guest.match.view().opponentName).toBeNull();
    expect(host.match.view().opponentName).toBe('Bea');

    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS);
    expect(guest.match.view().phase).toBe('playing');

    // El invitado mueve su ficha de la esquina hacia arriba; el árbitro lo confirma.
    expect(guest.match.move(63, 'U')).toEqual({ ok: true });
    expect(guest.match.view().state.version).toBe(host.match.view().state.version);
    expect(guest.match.view().state.cells).toEqual(host.match.view().state.cells);

    // El anfitrión mueve y el invitado recibe el delta.
    expect(host.match.move(0, 'D')).toEqual({ ok: true });
    expect(guest.match.view().state.cells).toEqual(host.match.view().state.cells);

    // Los repartos llegan a los dos y al final los dos ven el mismo resultado.
    await vi.advanceTimersByTimeAsync(180_000);
    expect(host.match.view().phase).toBe('finished');
    expect(guest.match.view().phase).toBe('finished');
    expect(guest.match.view().state.result).toEqual(host.match.view().state.result);
    expect(guest.match.view().state.cells).toEqual(host.match.view().state.cells);
    expect(host.games.finishGame).toHaveBeenCalledTimes(1);
    expect(guest.games.finishGame).not.toHaveBeenCalled();
  });
});

/** Anfitrión que ya ha medido un retraso de un sentido de `d` ms con el invitado. */
function fairHost(rows, d = 100) {
  const t = recoveredHost(rows);
  t.channel.receive('pong', { t: Date.now() - 2 * d });
  return t;
}

describe('createMatch: igualdad entre anfitrión e invitado', () => {
  it('el anfitrión manda un ping cada 2 s y el invitado lo devuelve tal cual', () => {
    const host = recoveredHost(['A2 .', '. B2']);
    vi.advanceTimersByTime(TICK_MS);
    expect(host.channel.last('ping')).toEqual({ t: T0 + TICK_MS });
    vi.advanceTimersByTime(PING_EVERY_MS - TICK_MS);
    expect(host.channel.count('ping')).toBe(1);
    vi.advanceTimersByTime(TICK_MS);
    expect(host.channel.count('ping')).toBe(2);
    host.channel.receive('ping', { t: 1 }); // el anfitrión no contesta pings
    expect(host.channel.count('pong')).toBe(0);
    host.match.destroy();

    const guest = syncedGuest(['A2 .', '. B2']);
    guest.channel.receive('ping', { t: 123 });
    expect(guest.channel.last('pong')).toEqual({ t: 123 });
    guest.channel.receive('pong', { t: 0 }); // el invitado no mide ni se retrasa
    vi.advanceTimersByTime(PING_EVERY_MS);
    expect(guest.channel.count('ping')).toBe(0);
    expect(guest.match.move(3, 'U')).toEqual({ ok: true });
    expect(guest.channel.count('intent')).toBe(1);
    guest.match.destroy();
  });

  it('con retraso, la jugada del anfitrión se ve al momento pero el árbitro la aplica después', () => {
    const t = fairHost(['A2 . .', '. . .', '. . B2'], 100);
    expect(t.match.move(0, 'R')).toEqual({ ok: true });
    expect(t.channel.count('delta')).toBe(0);
    expect(t.match.view().state.cells[2]).toBe(cell(A, 1)); // predicción
    expect(t.types()).toContain('predict');
    vi.advanceTimersByTime(100);
    expect(t.channel.last('delta')).toMatchObject({ v: 1, t: 'move', p: A, m: [0, 'R'] });
    expect(t.match.view().state.cells[2]).toBe(cell(A, 1)); // confirmada, aún sin ver: sigue la predicción
    expect(t.types()).not.toContain('delta'); // la interfaz se entera con el retraso
    vi.advanceTimersByTime(100);
    expect(t.types()).toContain('delta');
    expect(t.match.view().state.version).toBe(1);
    expect(t.match.view().state.cells[2]).toBe(cell(A, 1));
    t.match.destroy();
  });

  it('con retraso, el anfitrión ve las jugadas del invitado con ese mismo retraso', () => {
    const t = fairHost(['A2 . .', '. . .', '. . B2'], 100);
    t.channel.receive('intent', { p: B, from: 8, dir: 'L', baseV: 0 });
    expect(t.channel.last('delta')).toMatchObject({ v: 1, p: B }); // el árbitro la aplica y la difunde ya
    expect(t.match.view().state.version).toBe(0);
    expect(t.types()).not.toContain('delta');
    vi.advanceTimersByTime(100);
    expect(t.match.view().state.version).toBe(1);
    expect(t.types()).toContain('delta');
    t.match.destroy();
  });

  it('si al llegar al árbitro su jugada ya no vale, avisa a la interfaz con un reject', () => {
    // B adopta el gato de A antes de que llegue la jugada de A.
    const t = fairHost(['A2 . B4', '. . .', '. . .'], 100);
    expect(t.match.move(0, 'D')).toEqual({ ok: true });
    t.channel.receive('intent', { p: B, from: 2, dir: 'L', baseV: 0 });
    vi.advanceTimersByTime(100);
    expect(t.channel.last('reject')).toEqual({ p: A, baseV: 1, reason: 'not-yours' });
    vi.advanceTimersByTime(100);
    expect(t.events.find((e) => e.type === 'reject').detail).toEqual({ p: A, baseV: 1, reason: 'not-yours' });
    // La predicción desaparece y se ve el gato adoptado.
    expect(t.match.view().state.cells[0]).toBe(cell(B, 1));
    expect(t.match.view().state.cells[6]).toBe(0);
    t.match.destroy();
  });

  it('con retraso también valida y respeta la pausa entre movimientos', () => {
    const t = fairHost(['A2 . .', '. . .', '. . B2'], 100);
    expect(t.match.move(8, 'L')).toEqual({ ok: false, reason: 'not-yours' });
    expect(t.match.move(0, 'R')).toEqual({ ok: true });
    expect(t.match.move(2, 'D')).toEqual({ ok: false, reason: 'cooldown' });
    vi.advanceTimersByTime(150);
    expect(t.match.move(2, 'D')).toEqual({ ok: true }); // sobre la predicción
    vi.advanceTimersByTime(500);
    // El gato bajó hasta pararse junto al de B (mismo nivel): ahora está en 5.
    expect(t.match.move(5, 'L')).toEqual({ ok: true }); // las jugadas antiguas ya se olvidaron
    vi.advanceTimersByTime(200);
    expect(t.match.view().state.cells[3]).toBe(cell(A, 1));
    t.match.destroy();
  });

  it('al acabar se ve el estado final aunque haya retraso, y no quedan temporizadores', async () => {
    const t = fairHost(['A2 . .', '. . .', '. . B2'], 100);
    t.match.move(0, 'R');
    await vi.advanceTimersByTimeAsync(180_000);
    expect(t.match.view().phase).toBe('finished');
    expect(t.match.view().state.status).toBe('finished');
    expect(t.types()).toContain('end');
    expect(vi.getTimerCount()).toBe(0);
  });
});
