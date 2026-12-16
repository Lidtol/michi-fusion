import { cell, isEmpty, ownerOf, MAX_EXP, NEUTRAL, PLAYER_A, PLAYER_B } from './cell.js';

export const SIZE = 8;
export const DURATION_MS = 180_000;
export const NEUTRAL_EVERY_MS = 2_000;
export const OWN_EVERY_MS = 5_000;

/** Índice de la celda de la fila r y la columna c. */
export const indexOf = (r, c, size = SIZE) => r * size + c;

export const createBoard = (size = SIZE) => new Uint8Array(size * size);

/** Tablero inicial: dos 2 de A arriba a la izquierda y dos 2 de B abajo a la derecha. */
export function initialBoard(size = SIZE) {
  const cells = createBoard(size);
  const last = size * size - 1;
  cells[0] = cell(PLAYER_A, 1);
  cells[1] = cell(PLAYER_A, 1);
  cells[last] = cell(PLAYER_B, 1);
  cells[last - 1] = cell(PLAYER_B, 1);
  return cells;
}

/**
 * Estado completo de una partida. startedAt es el momento en que acaba la
 * cuenta atrás: antes de esa hora no se puede mover y no aparecen fichas.
 */
export function createState({
  cells = initialBoard(),
  seed = 1,
  startedAt = 0,
  durationMs = DURATION_MS,
} = {}) {
  return {
    size: Math.sqrt(cells.length),
    cells,
    version: 0,
    scores: [0, 0],
    lastMoveAt: [null, null],
    seed: seed >>> 0,
    startedAt,
    durationMs,
    nextNeutralAt: startedAt + NEUTRAL_EVERY_MS,
    nextOwnAt: startedAt + OWN_EVERY_MS,
    status: 'playing',
    result: null,
  };
}

/** Índices de las celdas vacías, en orden. */
export function emptyCells(cells) {
  const out = [];
  for (let i = 0; i < cells.length; i++) if (isEmpty(cells[i])) out.push(i);
  return out;
}

/** Celdas vacías de la mitad de un jugador: A arriba, B abajo. */
export function emptyCellsInHalf(cells, player) {
  const half = cells.length / 2;
  return emptyCells(cells).filter((i) => (player === PLAYER_A ? i < half : i >= half));
}

/** Índices de las fichas de un dueño. */
export function cellsOf(cells, owner) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    if (!isEmpty(cells[i]) && ownerOf(cells[i]) === owner) out.push(i);
  }
  return out;
}

/** 64 bytes → 88 caracteres en base64 (foto del tablero para la base de datos). */
export const toBase64 = (cells) => btoa(String.fromCharCode(...cells));

export const fromBase64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));

const OWNERS = { A: PLAYER_A, B: PLAYER_B, N: NEUTRAL };

/**
 * Convierte un dibujo legible en un estado, para escribir tests cortos.
 * Cada fila es una cadena con fichas separadas por espacios:
 * "." vacía, "A2" un 2 de A, "B8" un 8 de B, "N4" un 4 neutral.
 */
export function fromRows(rows, options = {}) {
  const tokens = rows.map((row) => row.trim().split(/\s+/));
  const size = tokens.length;
  const cells = createBoard(size);
  tokens.forEach((row, r) => {
    if (row.length !== size) throw new Error(`La fila ${r} no tiene ${size} celdas`);
    row.forEach((token, c) => {
      if (token === '.') return;
      const owner = OWNERS[token[0]];
      const value = Number(token.slice(1));
      const exp = Math.log2(value);
      if (owner === undefined || !Number.isInteger(exp) || exp < 1 || exp > MAX_EXP) {
        throw new Error(`Ficha no válida: ${token}`);
      }
      cells[indexOf(r, c, size)] = cell(owner, exp);
    });
  });
  return createState({ ...options, cells });
}
