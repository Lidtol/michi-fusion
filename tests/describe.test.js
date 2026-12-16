import { describe, it, expect } from 'vitest';
import { fromRows } from '../src/game/board.js';
import { applyMove } from '../src/game/rules.js';
import { describeMove, MOVE_NAMES } from '../src/game/describe.js';
import { PLAYER_A, PLAYER_B } from '../src/game/cell.js';

const A = PLAYER_A;
const B = PLAYER_B;

/** Aplica el movimiento con las reglas de verdad y lo describe. */
function describeOn(rows, player, from, dir) {
  const s = fromRows(rows);
  const r = applyMove(s, player, from, dir, 1000);
  expect(r.ok).toBe(true);
  return describeMove(s.cells, r.delta);
}

describe('describeMove', () => {
  it('deslizamiento sin choque: solo cambia de celda', () => {
    expect(describeOn(['A2 . . .', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 3, hit: null, kind: null, points: 0 });
  });

  it('siesta: se para al lado de una ficha con la que no interactúa', () => {
    expect(describeOn(['A2 . . B8', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 2, hit: null, kind: null, points: 0 });
  });

  it('achuchón: dos gatos propios iguales; acaba en la celda golpeada', () => {
    expect(describeOn(['A2 . . A2', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 3, hit: 3, kind: 'hug', points: 4 });
  });

  it('merienda: se come una ficha neutral de su valor', () => {
    expect(describeOn(['A4 . N4 .', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 2, hit: 2, kind: 'snack', points: 8 });
  });

  it('bufido: ataca a un gato rival de su nivel', () => {
    expect(describeOn(['. . . .', '. . . .', '. . . .', 'A8 . . B8'], B, 15, 'L'))
      .toEqual({ from: 15, to: 12, hit: 12, kind: 'hiss', points: 16 });
  });

  it('adopción tras deslizarse: el gato se para al lado y el rival cambia de color', () => {
    expect(describeOn(['A8 . B2 .', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 1, hit: 2, kind: 'adopt', points: 2 });
  });

  it('adopción sin moverse: el rival está pegado', () => {
    expect(describeOn(['A8 B4 . .', '. . . .', '. . . .', '. . . .'], A, 0, 'R'))
      .toEqual({ from: 0, to: 0, hit: 1, kind: 'adopt', points: 4 });
  });

  it('cada jugada tiene nombre', () => {
    expect(MOVE_NAMES).toEqual({ hug: 'Achuchón', snack: 'Merienda', hiss: 'Bufido', adopt: 'Adopción' });
  });
});
