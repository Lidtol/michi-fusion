import { expOf, ownerOf, valueOf, WIN_EXP, NEUTRAL, PLAYER_A, PLAYER_B } from './cell.js';
import { cellsOf } from './board.js';

/** Resultado: winner 1 (A), 2 (B) o 0 (empate), y el motivo. */
const result = (winner, reason) => ({ winner, reason });

export const isTimeUp = (state, now) => now >= state.startedAt + state.durationMs;

/** Suma de valores y ficha más alta de un jugador sobre el tablero. */
function material(cells, player) {
  let total = 0;
  let best = 0;
  for (const i of cellsOf(cells, player)) {
    total += valueOf(cells[i]);
    best = Math.max(best, expOf(cells[i]));
  }
  return { total, best };
}

/**
 * Gana quien tenga más puntos. Si empatan, quien sume más valor en fichas
 * propias; si sigue el empate, quien tenga la ficha más alta; si no, empate.
 */
export function decide(state, reason) {
  const [a, b] = state.scores;
  if (a !== b) return result(a > b ? PLAYER_A : PLAYER_B, reason);
  const ma = material(state.cells, PLAYER_A);
  const mb = material(state.cells, PLAYER_B);
  if (ma.total !== mb.total) return result(ma.total > mb.total ? PLAYER_A : PLAYER_B, reason);
  if (ma.best !== mb.best) return result(ma.best > mb.best ? PLAYER_A : PLAYER_B, reason);
  return result(0, reason);
}

/** Victoria inmediata si algún jugador tiene una ficha de 1024. null si no. */
export function checkWinTile(cells) {
  for (const b of cells) {
    if (expOf(b) >= WIN_EXP && ownerOf(b) !== NEUTRAL) return result(ownerOf(b), 'tile');
  }
  return null;
}

/**
 * KO: se comprueba en cada reparto de fichas propias. Si un jugador no tiene
 * fichas, pierde. Si ninguno tiene, se decide como al acabar el tiempo.
 */
export function checkKO(state) {
  const a = cellsOf(state.cells, PLAYER_A).length;
  const b = cellsOf(state.cells, PLAYER_B).length;
  if (a > 0 && b > 0) return null;
  if (a === 0 && b === 0) return decide(state, 'ko');
  return result(a === 0 ? PLAYER_B : PLAYER_A, 'ko');
}
