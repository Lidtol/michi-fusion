import { describe, it, expect } from 'vitest';
import { fromRows } from '../src/game/board.js';
import { applyMove, COOLDOWN_MS } from '../src/game/rules.js';
import { cell, NEUTRAL, PLAYER_A, PLAYER_B } from '../src/game/cell.js';

const A = PLAYER_A;
const B = PLAYER_B;

describe('applyMove: deslizar', () => {
  it('desliza la ficha hasta el borde sin dar puntos', () => {
    const s = fromRows(['A2 . . .', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.ok).toBe(true);
    expect(r.state.cells[0]).toBe(0);
    expect(r.state.cells[3]).toBe(cell(A, 1));
    expect(r.state.scores).toEqual([0, 0]);
    expect(r.delta).toEqual({ v: 1, t: 'move', p: A, m: [0, 'R'], c: [0, 0, 3, cell(A, 1)], s: [0, 0] });
  });

  it.each([
    ['U', 1],
    ['D', 13],
    ['L', 4],
    ['R', 7],
  ])('en la dirección %s acaba en la celda %i', (dir, target) => {
    const s = fromRows(['. . . .', '. A2 . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 5, dir, 1000);
    expect(r.state.cells[5]).toBe(0);
    expect(r.state.cells[target]).toBe(cell(A, 1));
  });

  it('se para justo antes de una ficha con la que no interactúa', () => {
    const s = fromRows(['A2 . . B8', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.state.cells[2]).toBe(cell(A, 1));
    expect(r.state.cells[3]).toBe(cell(B, 3));
    expect(r.state.scores).toEqual([0, 0]);
  });

  it('no modifica el estado original', () => {
    const s = fromRows(['A2 . . .', '. . . .', '. . . .', '. . . .']);
    const before = s.cells.slice();
    applyMove(s, A, 0, 'R', 1000);
    expect(s.cells).toEqual(before);
    expect(s.version).toBe(0);
    expect(s.lastMoveAt).toEqual([null, null]);
  });
});

describe('applyMove: interacciones', () => {
  it('fusión: dos fichas propias iguales dan una del doble y suman el valor nuevo', () => {
    const s = fromRows(['A2 . A2 .', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.ok).toBe(true);
    expect(r.state.cells[0]).toBe(0);
    expect(r.state.cells[2]).toBe(cell(A, 2));
    expect(r.state.scores).toEqual([4, 0]);
    expect(r.delta.c).toEqual([0, 0, 2, cell(A, 2)]);
  });

  it('captura: se come la ficha neutral del mismo valor', () => {
    const s = fromRows(['A4 N4 . .', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.state.cells[1]).toBe(cell(A, 3));
    expect(r.state.scores).toEqual([8, 0]);
  });

  it('enemiga del mismo valor: no hay duelo, se para al lado sin puntos', () => {
    const s = fromRows(['B8 . . .', '. . . .', '. . . .', 'A8 . . .']);
    const r = applyMove(s, A, 12, 'U', 1000);
    expect(r.state.cells[4]).toBe(cell(A, 3));
    expect(r.state.cells[0]).toBe(cell(B, 3));
    expect(r.state.scores).toEqual([0, 0]);
  });

  it('el jugador B suma en su marcador', () => {
    const s = fromRows(['B2 B2 . .', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, B, 1, 'L', 1000);
    expect(r.state.cells[0]).toBe(cell(B, 2));
    expect(r.state.scores).toEqual([0, 4]);
  });

  it('conversión: la ficha enemiga más pequeña cambia de color y conserva su valor', () => {
    const s = fromRows(['A8 . . B2', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.state.cells[2]).toBe(cell(A, 3));
    expect(r.state.cells[3]).toBe(cell(A, 1));
    expect(r.state.scores).toEqual([2, 0]);
    expect(r.delta.c).toEqual([0, 0, 2, cell(A, 3), 3, cell(A, 1)]);
  });

  it('conversión sin moverse cuando la enemiga ya está al lado', () => {
    const s = fromRows(['A8 B4 . .', '. . . .', '. . . .', '. . . .']);
    const r = applyMove(s, A, 0, 'R', 1000);
    expect(r.state.cells[0]).toBe(cell(A, 3));
    expect(r.state.cells[1]).toBe(cell(A, 2));
    expect(r.delta.c).toEqual([1, cell(A, 2)]);
  });

  it.each([
    ['propia de distinto valor', 'A4 A2 . .'],
    ['neutral más pequeña', 'A4 N2 . .'],
    ['neutral más grande', 'A2 N4 . .'],
    ['enemiga más grande', 'A2 B4 . .'],
    ['enemiga del mismo valor', 'A4 B4 . .'],
    ['dos 2048 (no caben en 4 bits)', 'A2048 A2048 . .'],
  ])('bloqueo sin moverse contra una ficha %s: se rechaza', (_name, row) => {
    const s = fromRows([row, '. . . .', '. . . .', '. . . .']);
    expect(applyMove(s, A, 0, 'R', 1000)).toEqual({ ok: false, reason: 'no-effect' });
  });

  it('rechaza mover hacia el borde si ya está pegada a él', () => {
    const s = fromRows(['. . . A2', '. . . .', '. . . .', '. . . .']);
    expect(applyMove(s, A, 3, 'R', 1000)).toEqual({ ok: false, reason: 'no-effect' });
  });
});

describe('applyMove: validaciones', () => {
  const s = fromRows(['A2 . . B2', '. . . .', '. . . .', '. . . .']);

  it('rechaza si la partida no está en juego', () => {
    expect(applyMove({ ...s, status: 'finished' }, A, 0, 'R', 1000)).toEqual({ ok: false, reason: 'not-playing' });
  });

  it('rechaza durante la cuenta atrás', () => {
    expect(applyMove({ ...s, startedAt: 3000 }, A, 0, 'R', 2999)).toEqual({ ok: false, reason: 'countdown' });
  });

  it('rechaza jugadores que no son A ni B', () => {
    expect(applyMove(s, 0, 0, 'R', 1000)).toEqual({ ok: false, reason: 'bad-player' });
  });

  it('rechaza direcciones desconocidas', () => {
    expect(applyMove(s, A, 0, 'X', 1000)).toEqual({ ok: false, reason: 'bad-direction' });
  });

  it.each([-1, 16, 1.5, '0'])('rechaza la casilla %s fuera del tablero', (from) => {
    expect(applyMove(s, A, from, 'R', 1000)).toEqual({ ok: false, reason: 'out-of-board' });
  });

  it('rechaza mover una celda vacía o una ficha ajena', () => {
    expect(applyMove(s, A, 1, 'R', 1000)).toEqual({ ok: false, reason: 'not-yours' });
    expect(applyMove(s, A, 3, 'L', 1000)).toEqual({ ok: false, reason: 'not-yours' });
  });

  it('rechaza mover antes de 150 ms y deja mover justo a los 150 ms', () => {
    const t = { ...s, lastMoveAt: [1000, 0] };
    expect(applyMove(t, A, 0, 'D', 1100)).toEqual({ ok: false, reason: 'cooldown' });
    expect(applyMove(t, A, 0, 'D', 1000 + COOLDOWN_MS).ok).toBe(true);
  });

  it('la pausa es independiente para cada jugador', () => {
    const r1 = applyMove(s, A, 0, 'D', 1000);
    expect(r1.state.lastMoveAt).toEqual([1000, null]);
    const r2 = applyMove(r1.state, B, 3, 'D', 1010);
    expect(r2.ok).toBe(true);
    expect(r2.state.lastMoveAt).toEqual([1000, 1010]);
    expect(r2.state.version).toBe(2);
  });
});

describe('applyMove: fichas neutrales', () => {
  it('nadie puede mover una ficha neutral', () => {
    const s = fromRows(['N2 . . .', '. . . .', '. . . .', '. . . .']);
    expect(applyMove(s, A, 0, 'R', 1000).reason).toBe('not-yours');
    expect(s.cells[0]).toBe(cell(NEUTRAL, 1));
  });
});
