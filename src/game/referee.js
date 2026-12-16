import { PLAYER_A, PLAYER_B } from './cell.js';
import { NEUTRAL_EVERY_MS, OWN_EVERY_MS } from './board.js';
import { applyMove } from './rules.js';
import { spawnNeutral, spawnOwn } from './spawn.js';
import { checkKO, checkWinTile, decide, isTimeUp } from './outcome.js';

// El árbitro corre en el navegador del anfitrión. Recibe las intenciones de los
// dos jugadores (también las del propio anfitrión) en orden de llegada, las
// valida sobre su tablero y devuelve los mensajes que hay que difundir:
//   { event: 'delta', payload: delta }        cambio confirmado
//   { event: 'reject', payload: { p, baseV, reason } }   intención rechazada
// Todo es puro: recibe el estado y la hora y devuelve { state, messages }.

/** Cierra la partida y genera el delta 'end'. */
export function finish(state, { winner, reason }) {
  const delta = { v: state.version + 1, t: 'end', p: 0, c: [], s: [...state.scores], w: winner, r: reason };
  const next = { ...state, version: delta.v, status: 'finished', result: { winner, reason } };
  return { state: next, messages: [{ event: 'delta', payload: delta }] };
}

/** Une dos resultados { state, messages } seguidos. */
const chain = (first, second) => ({
  state: second.state,
  messages: [...first.messages, ...second.messages],
});

/** Procesa una intención de movimiento { p, from, dir, baseV }. */
export function handleIntent(state, intent, now) {
  const r = applyMove(state, intent.p, intent.from, intent.dir, now);
  if (!r.ok) {
    const payload = { p: intent.p, baseV: intent.baseV, reason: r.reason };
    return { state, messages: [{ event: 'reject', payload }] };
  }
  const moved = { state: r.state, messages: [{ event: 'delta', payload: r.delta }] };
  const win = checkWinTile(r.state.cells);
  return win ? chain(moved, finish(r.state, win)) : moved;
}

/** Abandono: el jugador que se desconecta pierde. */
export function forfeit(state, loser) {
  if (state.status !== 'playing') return { state, messages: [] };
  return finish(state, { winner: loser === PLAYER_A ? PLAYER_B : PLAYER_A, reason: 'abandon' });
}

/** Añade un reparto si cabe en el tablero. */
function addSpawn(acc, spawned) {
  return spawned ? chain(acc, { state: spawned.state, messages: [{ event: 'delta', payload: spawned.delta }] }) : acc;
}

/**
 * Se llama periódicamente (por ejemplo cada 100 ms) con la hora actual.
 * Hace los repartos que toquen y acaba la partida por tiempo o por KO.
 * Si se llama con retraso, recupera los repartos pendientes en orden.
 */
export function tick(state, now) {
  let acc = { state, messages: [] };
  if (state.status !== 'playing') return acc;

  while (acc.state.nextNeutralAt <= now || acc.state.nextOwnAt <= now) {
    const s = acc.state;
    if (isTimeUp(s, Math.min(s.nextNeutralAt, s.nextOwnAt))) break;

    if (s.nextNeutralAt <= s.nextOwnAt) {
      acc = { ...acc, state: { ...s, nextNeutralAt: s.nextNeutralAt + NEUTRAL_EVERY_MS } };
      acc = addSpawn(acc, spawnNeutral(acc.state));
    } else {
      acc = { ...acc, state: { ...s, nextOwnAt: s.nextOwnAt + OWN_EVERY_MS } };
      const ko = checkKO(acc.state);
      if (ko) return chain(acc, finish(acc.state, ko));
      acc = addSpawn(acc, spawnOwn(acc.state, PLAYER_A));
      acc = addSpawn(acc, spawnOwn(acc.state, PLAYER_B));
    }
  }

  if (isTimeUp(acc.state, now)) return chain(acc, finish(acc.state, decide(acc.state, 'time')));
  return acc;
}
