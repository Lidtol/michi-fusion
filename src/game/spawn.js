import { cell, NEUTRAL } from './cell.js';
import { cellsOf, emptyCells, emptyCellsInHalf } from './board.js';
import { applyChanges } from './delta.js';

/** Probabilidad de que una ficha neutral nueva sea un 2 (si no, es un 4). */
export const NEUTRAL_TWO_CHANCE = 0.9;

/**
 * Máximo de fichas neutrales a la vez en el tablero. Al llegar al tope dejan de
 * salir hasta que alguien se come una; así no se acumulan y siempre hay comida.
 */
export const MAX_NEUTRALS = 6;

/**
 * Generador pseudoaleatorio mulberry32 en versión pura: recibe la semilla y
 * devuelve el número (entre 0 y 1) y la semilla siguiente. Con la misma semilla
 * sale siempre la misma secuencia, así una partida se puede repetir y testear.
 */
export function nextRandom(seed) {
  const nextSeed = (seed + 0x6d2b79f5) >>> 0;
  let t = nextSeed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, seed: nextSeed };
}

/** Elige un elemento de la lista con el generador. */
function pick(list, seed) {
  const r = nextRandom(seed);
  return { item: list[Math.floor(r.value * list.length)], seed: r.seed };
}

/** Pone `byte` en una de las celdas `options` y devuelve el estado y el delta. */
function place(state, options, makeByte) {
  const chosen = pick(options, state.seed);
  const { byte, seed: finalSeed } = makeByte(chosen.seed);
  const changes = [chosen.item, byte];
  const delta = { v: state.version + 1, t: 'spawn', p: 0, c: changes, s: [...state.scores] };
  return {
    state: { ...state, cells: applyChanges(state.cells, changes), version: delta.v, seed: finalSeed },
    delta,
  };
}

/**
 * Ficha neutral en una celda vacía al azar: un 2 (90 %) o un 4 (10 %).
 * null si el tablero está lleno o si ya hay MAX_NEUTRALS fichas neutrales.
 */
export function spawnNeutral(state) {
  if (cellsOf(state.cells, NEUTRAL).length >= MAX_NEUTRALS) return null;
  const options = emptyCells(state.cells);
  if (options.length === 0) return null;
  return place(state, options, (seed) => {
    const r = nextRandom(seed);
    return { byte: cell(NEUTRAL, r.value < NEUTRAL_TWO_CHANCE ? 1 : 2), seed: r.seed };
  });
}

/** Ficha de 2 del jugador en su mitad; si está llena, en cualquier celda vacía. null si no cabe. */
export function spawnOwn(state, player) {
  const half = emptyCellsInHalf(state.cells, player);
  const options = half.length > 0 ? half : emptyCells(state.cells);
  if (options.length === 0) return null;
  return place(state, options, (seed) => ({ byte: cell(player, 1), seed }));
}
