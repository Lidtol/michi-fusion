import { cell, expOf, isEmpty, isPlayer, ownerOf, MAX_EXP, NEUTRAL } from './cell.js';
import { applyChanges } from './delta.js';

/** Pausa mínima entre dos movimientos del mismo jugador. */
export const COOLDOWN_MS = 150;

/** Desplazamiento en [fila, columna] de cada dirección. */
export const DIRECTIONS = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };

const reject = (reason) => ({ ok: false, reason });

/**
 * Desliza la ficha desde `from` en la dirección [dr, dc] hasta el borde o
 * hasta la primera ficha. Devuelve dónde se para y a quién golpea (-1 = nadie).
 */
function slide(cells, size, from, [dr, dc]) {
  let r = Math.floor(from / size);
  let c = from % size;
  for (;;) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= size || nc < 0 || nc >= size) return { stop: r * size + c, hit: -1 };
    const next = nr * size + nc;
    if (!isEmpty(cells[next])) return { stop: r * size + c, hit: next };
    r = nr;
    c = nc;
  }
}

/**
 * Decide qué pasa cuando la ficha del jugador (exponente `exp`) choca con `target`.
 *  - propia o neutral del mismo valor: fusión o captura. La ficha golpeada pasa
 *    a ser del jugador con el doble de valor y el origen queda vacío.
 *  - enemiga más pequeña: conversión. Cambia de color y conserva su valor.
 *  - cualquier otro caso, también una enemiga del mismo valor: bloqueo, sin
 *    interacción. Antes ese choque lo ganaba quien atacaba (el «bufido»), y eso
 *    premiaba esperar a que el rival se acercara en vez de jugar mejor.
 */
function interact(player, exp, target) {
  const tExp = expOf(target);
  const tOwner = ownerOf(target);
  const enemy = tOwner !== player && tOwner !== NEUTRAL;
  if (tExp === exp && exp < MAX_EXP && !enemy) {
    return { kind: 'fuse', byte: cell(player, exp + 1), points: 1 << (exp + 1) };
  }
  if (enemy && tExp < exp) {
    return { kind: 'convert', byte: cell(player, tExp), points: 1 << tExp };
  }
  return null;
}

/**
 * Aplica el movimiento de un jugador. Función pura: no modifica `state`.
 * Devuelve { ok: true, state, delta } o { ok: false, reason }.
 */
export function applyMove(state, player, from, dir, now) {
  const { cells, size } = state;
  if (state.status !== 'playing') return reject('not-playing');
  if (now < state.startedAt) return reject('countdown');
  if (!isPlayer(player)) return reject('bad-player');
  if (!DIRECTIONS[dir]) return reject('bad-direction');
  if (!Number.isInteger(from) || from < 0 || from >= cells.length) return reject('out-of-board');

  const mover = cells[from];
  if (isEmpty(mover) || ownerOf(mover) !== player) return reject('not-yours');

  const last = state.lastMoveAt[player - 1];
  if (last !== null && now - last < COOLDOWN_MS) return reject('cooldown');

  const { stop, hit } = slide(cells, size, from, DIRECTIONS[dir]);
  const result = hit === -1 ? null : interact(player, expOf(mover), cells[hit]);

  let changes;
  let points = 0;
  if (result?.kind === 'fuse') {
    changes = [from, 0, hit, result.byte];
    points = result.points;
  } else {
    changes = stop === from ? [] : [from, 0, stop, mover];
    if (result) {
      changes.push(hit, result.byte);
      points = result.points;
    }
  }
  if (changes.length === 0) return reject('no-effect');

  const scores = [...state.scores];
  scores[player - 1] += points;
  const lastMoveAt = [...state.lastMoveAt];
  lastMoveAt[player - 1] = now;

  const delta = { v: state.version + 1, t: 'move', p: player, m: [from, dir], c: changes, s: scores };
  return {
    ok: true,
    state: {
      ...state,
      cells: applyChanges(cells, changes),
      version: delta.v,
      scores,
      lastMoveAt,
    },
    delta,
  };
}
