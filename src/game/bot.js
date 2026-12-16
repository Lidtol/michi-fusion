import { cellsOf } from './board.js';
import { applyMove, DIRECTIONS } from './rules.js';
import { nextRandom } from './spawn.js';

// Cerebro del bot del modo práctica. Es codicioso: prueba todos sus
// movimientos posibles con las mismas reglas que los jugadores (applyMove) y
// se queda con el que más puntos da. Si ninguno da puntos, elige uno al azar
// con el generador con semilla, así el bot es repetible en los tests.

/**
 * Todos los movimientos válidos del jugador, con los puntos que ganaría.
 * La pausa de 150 ms no cuenta aquí: de eso se encarga quien llama al bot.
 */
export function possibleMoves(state, player, now) {
  const free = { ...state, lastMoveAt: [null, null] };
  const moves = [];
  for (const from of cellsOf(state.cells, player)) {
    for (const dir of Object.keys(DIRECTIONS)) {
      const r = applyMove(free, player, from, dir, now);
      if (r.ok) moves.push({ from, dir, points: r.state.scores[player - 1] - state.scores[player - 1] });
    }
  }
  return moves;
}

/**
 * Elige el movimiento del bot. Devuelve { move: { from, dir } | null, seed }:
 * move es null si no tiene ningún movimiento válido; seed es la semilla siguiente.
 */
export function chooseMove(state, player, now, seed) {
  const moves = possibleMoves(state, player, now);
  if (moves.length === 0) return { move: null, seed };
  const best = Math.max(...moves.map((m) => m.points));
  const options = moves.filter((m) => m.points === best);
  const r = nextRandom(seed);
  const { from, dir } = options[Math.floor(r.value * options.length)];
  return { move: { from, dir }, seed: r.seed };
}
