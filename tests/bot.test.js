import { describe, it, expect } from 'vitest';
import { fromRows } from '../src/game/board.js';
import { PLAYER_A, PLAYER_B } from '../src/game/cell.js';
import { chooseMove, possibleMoves } from '../src/game/bot.js';

const B = PLAYER_B;

describe('possibleMoves', () => {
  it('lista los movimientos válidos con los puntos que dan', () => {
    const s = fromRows(['B2 B2 .', '. . .', '. . .']);
    const moves = possibleMoves(s, B, 0);
    expect(moves).toContainEqual({ from: 0, dir: 'R', points: 4 }); // achuchón
    expect(moves).toContainEqual({ from: 1, dir: 'L', points: 4 });
    expect(moves).toContainEqual({ from: 0, dir: 'D', points: 0 });
    expect(moves.some((m) => m.from === 0 && m.dir === 'L')).toBe(false); // contra el borde no hace nada
  });

  it('no tiene en cuenta la pausa de 150 ms', () => {
    const s = { ...fromRows(['B2 . .', '. . .', '. . .']), lastMoveAt: [null, 100] };
    expect(possibleMoves(s, B, 110).length).toBeGreaterThan(0);
  });

  it('sin fichas propias no hay movimientos', () => {
    expect(possibleMoves(fromRows(['A2 . .', '. . .', '. . .']), B, 0)).toEqual([]);
  });
});

describe('chooseMove', () => {
  it('elige el movimiento que más puntos da', () => {
    // Puede adoptar el 2 de A (2 puntos) o comerse el pescadito de 4 (8 puntos).
    const s = fromRows(['A2 B4 N4', '. . .', '. . .']);
    expect(chooseMove(s, B, 0, 1).move).toEqual({ from: 1, dir: 'R' });
  });

  it('con un empate a puntos elige con la semilla, y siempre igual para la misma semilla', () => {
    const s = fromRows(['B2 . .', '. . .', '. . .']);
    const a = chooseMove(s, B, 0, 7);
    expect(chooseMove(s, B, 0, 7)).toEqual(a);
    expect(['R', 'D']).toContain(a.move.dir);
    expect(a.seed).not.toBe(7);
    // Con varias semillas salen movimientos distintos.
    const dirs = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => chooseMove(s, B, 0, seed).move.dir));
    expect(dirs.size).toBe(2);
  });

  it('si no puede mover, devuelve null y la misma semilla', () => {
    const s = fromRows(['A8 B2', 'A8 A8']);
    expect(chooseMove(s, B, 0, 3)).toEqual({ move: null, seed: 3 });
    expect(chooseMove(s, PLAYER_A, 0, 3).move).not.toBeNull();
  });
});
