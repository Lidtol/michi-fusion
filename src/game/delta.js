// Un delta es la lista corta de celdas que cambian en un movimiento, un reparto
// o el final de la partida. Es lo que viaja por el WebSocket y lo que se guarda
// en game_moves, así nunca hace falta enviar el tablero entero.
//
// { v: versión resultante, t: 'move' | 'spawn' | 'end', p: jugador (0 = sistema),
//   m: [origen, dirección] (solo en 'move'), c: [índice, byte, índice, byte …],
//   s: [puntos A, puntos B], w y r: ganador y motivo (solo en 'end') }

/** Copia el tablero y escribe los pares [índice, byte] de c. */
export function applyChanges(cells, c) {
  const next = cells.slice();
  for (let k = 0; k < c.length; k += 2) next[c[k]] = c[k + 1];
  return next;
}

/**
 * Aplica un delta confirmado por el árbitro.
 * - 'stale': la versión ya está aplicada (mensaje repetido): se ignora.
 * - 'gap': falta alguna versión intermedia: hay que pedir una foto completa (sync).
 */
export function applyDelta(state, delta) {
  if (delta.v <= state.version) return { ok: false, reason: 'stale' };
  if (delta.v > state.version + 1) return { ok: false, reason: 'gap' };

  const next = {
    ...state,
    cells: applyChanges(state.cells, delta.c),
    version: delta.v,
    scores: [...delta.s],
  };
  if (delta.t === 'end') {
    next.status = 'finished';
    next.result = { winner: delta.w, reason: delta.r };
  }
  return { ok: true, state: next };
}
