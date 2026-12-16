import { describe, it, expect } from 'vitest';
import { isTimeUp, decide, checkWinTile, checkKO } from '../src/game/outcome.js';
import { createState, fromRows } from '../src/game/board.js';
import { PLAYER_A, PLAYER_B } from '../src/game/cell.js';

describe('isTimeUp', () => {
  it('acaba justo a los 180 s desde startedAt', () => {
    const s = createState({ startedAt: 3000 });
    expect(isTimeUp(s, 182_999)).toBe(false);
    expect(isTimeUp(s, 183_000)).toBe(true);
  });
});

describe('decide', () => {
  const board = ['A2 .', '. B2'];

  it('gana quien tiene más puntos', () => {
    expect(decide({ ...fromRows(board), scores: [10, 4] }, 'time')).toEqual({ winner: PLAYER_A, reason: 'time' });
    expect(decide({ ...fromRows(board), scores: [4, 10] }, 'time')).toEqual({ winner: PLAYER_B, reason: 'time' });
  });

  it('empate a puntos: gana quien suma más valor en fichas propias', () => {
    expect(decide(fromRows(['A4 .', '. B2']), 'time').winner).toBe(PLAYER_A);
    expect(decide(fromRows(['A2 .', '. B4']), 'time').winner).toBe(PLAYER_B);
  });

  it('empate en valor: gana quien tiene la ficha más alta', () => {
    expect(decide(fromRows(['A4 .', 'B2 B2']), 'time').winner).toBe(PLAYER_A);
    expect(decide(fromRows(['A2 A2', 'B4 .']), 'time').winner).toBe(PLAYER_B);
  });

  it('si todo coincide, es empate', () => {
    expect(decide(fromRows(board), 'time')).toEqual({ winner: 0, reason: 'time' });
  });
});

describe('checkWinTile', () => {
  it('gana al instante quien forma un 1024', () => {
    expect(checkWinTile(fromRows(['A1024 .', '. B2']).cells)).toEqual({ winner: PLAYER_A, reason: 'tile' });
    expect(checkWinTile(fromRows(['A2 .', '. B1024']).cells)).toEqual({ winner: PLAYER_B, reason: 'tile' });
  });

  it('un 1024 neutral o fichas pequeñas no dan la victoria', () => {
    expect(checkWinTile(fromRows(['N1024 .', '. B512']).cells)).toBeNull();
  });
});

describe('checkKO', () => {
  it('si los dos tienen fichas, sigue la partida', () => {
    expect(checkKO(fromRows(['A2 .', '. B2']))).toBeNull();
  });

  it('pierde quien se queda sin fichas', () => {
    expect(checkKO(fromRows(['N2 .', '. B2']))).toEqual({ winner: PLAYER_B, reason: 'ko' });
    expect(checkKO(fromRows(['A2 .', '. N2']))).toEqual({ winner: PLAYER_A, reason: 'ko' });
  });

  it('si ninguno tiene fichas, deciden los puntos', () => {
    const s = { ...fromRows(['N2 .', '. .']), scores: [3, 9] };
    expect(checkKO(s)).toEqual({ winner: PLAYER_B, reason: 'ko' });
  });
});
