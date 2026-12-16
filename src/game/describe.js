import { expOf, ownerOf, valueOf, NEUTRAL } from './cell.js';

// Traduce un delta de movimiento a algo que se pueda enseñar en pantalla:
// de dónde a dónde se ha deslizado el gato, con qué ha chocado, qué jugada
// ha sido y cuántos puntos ha dado. Es puro: no toca el DOM.

/** Nombre de cada jugada, igual que en las reglas. */
export const MOVE_NAMES = { hug: 'Achuchón', snack: 'Merienda', hiss: 'Bufido', adopt: 'Adopción' };

/**
 * @param {Uint8Array|number[]} before  tablero justo antes del delta
 * @param {object} delta                delta de tipo 'move' ({ p, m: [from, dir], c })
 * @returns {{ from: number, to: number, hit: number|null, kind: string|null, points: number }}
 *   to: celda donde acaba el gato que se ha movido.
 *   hit: celda de la ficha golpeada que ha cambiado (null si solo se ha deslizado).
 *   kind: 'hug' | 'snack' | 'hiss' | 'adopt' | null.
 */
export function describeMove(before, delta) {
  const [from] = delta.m;
  const result = { from, to: from, hit: null, kind: null, points: 0 };
  for (let k = 0; k < delta.c.length; k += 2) {
    const i = delta.c[k];
    const next = delta.c[k + 1];
    const old = before[i];
    if (next === 0) continue; // la celda de salida queda vacía
    if (old === 0) {
      result.to = i; // deslizamiento hasta una celda vacía
      continue;
    }
    const owner = ownerOf(old);
    result.hit = i;
    result.points = valueOf(next);
    if (owner === delta.p) result.kind = 'hug';
    else if (owner === NEUTRAL) result.kind = 'snack';
    else result.kind = expOf(next) > expOf(old) ? 'hiss' : 'adopt';
    if (result.kind !== 'adopt') result.to = i; // en una fusión el gato acaba donde golpea
  }
  return result;
}
