import { describe, it, expect } from 'vitest';
import { nextRandom, spawnNeutral, spawnOwn, MAX_NEUTRALS, NEUTRAL_TWO_CHANCE } from '../src/game/spawn.js';
import { createState, createBoard, fromRows } from '../src/game/board.js';
import { cell, expOf, ownerOf, NEUTRAL, PLAYER_A, PLAYER_B } from '../src/game/cell.js';

/** Busca una semilla cuya segunda tirada cumpla la condición (la primera elige la celda). */
function seedWhere(test) {
  for (let seed = 1; ; seed++) {
    if (test(nextRandom(nextRandom(seed).seed).value)) return seed;
  }
}

describe('nextRandom', () => {
  it('con la misma semilla da siempre el mismo número', () => {
    expect(nextRandom(42)).toEqual(nextRandom(42));
  });

  it('da números entre 0 y 1 y avanza la semilla', () => {
    let seed = 123;
    for (let k = 0; k < 1000; k++) {
      const r = nextRandom(seed);
      expect(r.value).toBeGreaterThanOrEqual(0);
      expect(r.value).toBeLessThan(1);
      expect(r.seed).not.toBe(seed);
      seed = r.seed;
    }
  });
});

describe('spawnNeutral', () => {
  it('pone un 2 o un 4 neutral en una celda vacía y genera un delta spawn', () => {
    const s = createState({ seed: 5 });
    const r = spawnNeutral(s);
    const [index, byte] = r.delta.c;
    expect(s.cells[index]).toBe(0);
    expect(r.state.cells[index]).toBe(byte);
    expect(ownerOf(byte)).toBe(NEUTRAL);
    expect([1, 2]).toContain(expOf(byte));
    expect(r.delta).toMatchObject({ v: 1, t: 'spawn', p: 0, s: [0, 0] });
    expect(r.state.version).toBe(1);
    expect(r.state.seed).not.toBe(s.seed);
  });

  it('sale un 2 si la tirada es menor que 0,9 y un 4 si no', () => {
    const two = spawnNeutral(createState({ seed: seedWhere((v) => v < NEUTRAL_TWO_CHANCE) }));
    const four = spawnNeutral(createState({ seed: seedWhere((v) => v >= NEUTRAL_TWO_CHANCE) }));
    expect(two.delta.c[1]).toBe(cell(NEUTRAL, 1));
    expect(four.delta.c[1]).toBe(cell(NEUTRAL, 2));
  });

  it('es repetible: misma semilla, misma ficha en la misma celda', () => {
    expect(spawnNeutral(createState({ seed: 9 })).delta).toEqual(spawnNeutral(createState({ seed: 9 })).delta);
  });

  it('no hace nada si el tablero está lleno', () => {
    const cells = createBoard(2).fill(cell(PLAYER_A, 1));
    expect(spawnNeutral(createState({ cells }))).toBeNull();
  });

  it('con el tope de fichas neutrales en el tablero no sale ninguna más; con una menos, sí', () => {
    expect(MAX_NEUTRALS).toBe(6);
    const full = createBoard();
    for (let i = 0; i < MAX_NEUTRALS; i++) full[i] = cell(NEUTRAL, (i % 2) + 1);
    expect(spawnNeutral(createState({ cells: full }))).toBeNull();
    const oneLess = full.slice();
    oneLess[0] = 0;
    expect(ownerOf(spawnNeutral(createState({ cells: oneLess })).delta.c[1])).toBe(NEUTRAL);
  });

  it('los gatos no cuentan para el tope', () => {
    const cells = createBoard();
    for (let i = 0; i < 20; i++) cells[i] = cell(i % 2 ? PLAYER_A : PLAYER_B, 1);
    expect(spawnNeutral(createState({ cells }))).not.toBeNull();
  });
});

describe('spawnOwn', () => {
  it('pone un 2 de A en la mitad de arriba', () => {
    const r = spawnOwn(createState({ seed: 3 }), PLAYER_A);
    const [index, byte] = r.delta.c;
    expect(index).toBeLessThan(32);
    expect(byte).toBe(cell(PLAYER_A, 1));
  });

  it('pone un 2 de B en la mitad de abajo', () => {
    const r = spawnOwn(createState({ seed: 3 }), PLAYER_B);
    expect(r.delta.c[0]).toBeGreaterThanOrEqual(32);
    expect(r.delta.c[1]).toBe(cell(PLAYER_B, 1));
  });

  it('el tope de fichas neutrales no afecta a los gatitos propios', () => {
    const cells = createBoard();
    for (let i = 0; i < MAX_NEUTRALS; i++) cells[40 + i] = cell(NEUTRAL, 1);
    expect(spawnOwn(createState({ cells }), PLAYER_A).delta.c[1]).toBe(cell(PLAYER_A, 1));
  });

  it('si su mitad está llena, usa cualquier celda vacía', () => {
    const s = fromRows(['N2 N2', 'N2 .']);
    const r = spawnOwn(s, PLAYER_A);
    expect(r.delta.c).toEqual([3, cell(PLAYER_A, 1)]);
  });

  it('no hace nada si el tablero está lleno', () => {
    const s = fromRows(['N2 N2', 'N2 N2']);
    expect(spawnOwn(s, PLAYER_B)).toBeNull();
  });
});
