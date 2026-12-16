import { describe, it, expect } from 'vitest';
import {
  SIZE, DURATION_MS, NEUTRAL_EVERY_MS, OWN_EVERY_MS, indexOf, createBoard, initialBoard, createState, emptyCells,
  emptyCellsInHalf, cellsOf, toBase64, fromBase64, fromRows,
} from '../src/game/board.js';
import { cell, NEUTRAL, PLAYER_A, PLAYER_B } from '../src/game/cell.js';

describe('indexOf y createBoard', () => {
  it('calcula el índice r * size + c', () => {
    expect(indexOf(0, 0)).toBe(0);
    expect(indexOf(1, 2)).toBe(10);
    expect(indexOf(1, 2, 4)).toBe(6);
  });

  it('crea un tablero vacío de size × size bytes', () => {
    expect(createBoard()).toEqual(new Uint8Array(64));
    expect(createBoard(4)).toHaveLength(16);
  });
});

describe('initialBoard', () => {
  it('pone dos 2 de A arriba a la izquierda y dos 2 de B abajo a la derecha', () => {
    const cells = initialBoard();
    expect(cells[0]).toBe(cell(PLAYER_A, 1));
    expect(cells[1]).toBe(cell(PLAYER_A, 1));
    expect(cells[63]).toBe(cell(PLAYER_B, 1));
    expect(cells[62]).toBe(cell(PLAYER_B, 1));
    expect(emptyCells(cells)).toHaveLength(60);
  });

  it('funciona con otros tamaños', () => {
    const cells = initialBoard(4);
    expect(cells[15]).toBe(cell(PLAYER_B, 1));
  });
});

describe('createState', () => {
  it('tiene valores por defecto para empezar una partida', () => {
    const s = createState();
    expect(s.size).toBe(SIZE);
    expect(s.version).toBe(0);
    expect(s.scores).toEqual([0, 0]);
    expect(s.lastMoveAt).toEqual([null, null]);
    expect(s.durationMs).toBe(DURATION_MS);
    expect(s.status).toBe('playing');
    expect(s.result).toBeNull();
  });

  it('programa los repartos desde startedAt y guarda la semilla sin signo', () => {
    const s = createState({ seed: -1, startedAt: 3000 });
    expect(s.seed).toBe(4294967295);
    expect(s.nextNeutralAt).toBe(3000 + NEUTRAL_EVERY_MS);
    expect(s.nextOwnAt).toBe(3000 + OWN_EVERY_MS);
  });
});

describe('búsqueda de celdas', () => {
  const { cells } = fromRows([
    'A2 .  .  .',
    '.  N2 .  .',
    '.  .  B4 .',
    '.  .  .  A8',
  ]);

  it('lista las celdas vacías', () => {
    expect(emptyCells(cells)).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14]);
  });

  it('separa la mitad de arriba (A) y la de abajo (B)', () => {
    expect(emptyCellsInHalf(cells, PLAYER_A)).toEqual([1, 2, 3, 4, 6, 7]);
    expect(emptyCellsInHalf(cells, PLAYER_B)).toEqual([8, 9, 11, 12, 13, 14]);
  });

  it('lista las fichas de cada dueño', () => {
    expect(cellsOf(cells, PLAYER_A)).toEqual([0, 15]);
    expect(cellsOf(cells, PLAYER_B)).toEqual([10]);
    expect(cellsOf(cells, NEUTRAL)).toEqual([5]);
  });
});

describe('base64', () => {
  it('codifica 64 bytes en 88 caracteres y vuelve al mismo tablero', () => {
    const cells = initialBoard();
    const text = toBase64(cells);
    expect(text).toHaveLength(88);
    expect(fromBase64(text)).toEqual(cells);
  });
});

describe('fromRows', () => {
  it('convierte un dibujo en un estado', () => {
    const s = fromRows(['A2 B4', 'N2 .']);
    expect(s.size).toBe(2);
    expect([...s.cells]).toEqual([cell(PLAYER_A, 1), cell(PLAYER_B, 2), cell(NEUTRAL, 1), 0]);
  });

  it('acepta opciones del estado', () => {
    expect(fromRows(['.'], { seed: 7 }).seed).toBe(7);
  });

  it('falla si una fila no tiene el número de celdas correcto', () => {
    expect(() => fromRows(['A2 .', '.'])).toThrow('La fila 1 no tiene 2 celdas');
  });

  it.each(['X2', 'A3', 'A1', 'A', 'A4096'])('falla con la ficha no válida %s', (token) => {
    expect(() => fromRows([token])).toThrow(`Ficha no válida: ${token}`);
  });
});
