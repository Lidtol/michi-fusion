import { describe, it, expect } from 'vitest';
import { fromRows } from '../src/game/board.js';
import { cell, PLAYER_B } from '../src/game/cell.js';
import { predict } from '../src/game/prediction.js';

const B = PLAYER_B;

describe('predict', () => {
  it('sin intenciones pendientes dibuja lo confirmado', () => {
    const s = fromRows(['B2 . .', '. . .', '. . .']);
    const view = predict(s, [], B, 0);
    expect(view.cells).toEqual(s.cells);
    expect(view.lastMoveAt).toEqual([null, null]);
  });

  it('aplica las intenciones pendientes encima, sin comprobar la pausa de 150 ms', () => {
    const s = { ...fromRows(['B2 . .', '. . .', '. . B2']), lastMoveAt: [null, 5000] };
    // Dos movimientos seguidos con la misma hora: el árbitro los separará, la predicción no.
    const view = predict(s, [{ from: 0, dir: 'R' }, { from: 2, dir: 'D' }], B, 10);
    expect(view.cells[8]).toBe(cell(B, 2));
    expect(view.cells[0]).toBe(0);
    expect(view.version).toBe(2);
    expect(s.cells[0]).toBe(cell(B, 1)); // lo confirmado no cambia
  });

  it('se salta las intenciones que ya no son válidas', () => {
    const s = fromRows(['B2 . .', '. . .', '. . .']);
    const view = predict(s, [{ from: 4, dir: 'R' }, { from: 0, dir: 'D' }], B, 0);
    expect(view.cells[6]).toBe(cell(B, 1));
    expect(view.version).toBe(1);
  });
});
