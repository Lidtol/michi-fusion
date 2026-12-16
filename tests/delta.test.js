import { describe, it, expect } from 'vitest';
import { applyChanges, applyDelta } from '../src/game/delta.js';
import { createState, fromRows } from '../src/game/board.js';
import { applyMove } from '../src/game/rules.js';
import { cell, PLAYER_A } from '../src/game/cell.js';

describe('applyChanges', () => {
  it('escribe los pares [índice, byte] en una copia del tablero', () => {
    const cells = new Uint8Array(4);
    const next = applyChanges(cells, [0, 17, 3, 34]);
    expect([...next]).toEqual([17, 0, 0, 34]);
    expect([...cells]).toEqual([0, 0, 0, 0]);
  });
});

describe('applyDelta', () => {
  const host = fromRows(['A2 . . .', '. . . .', '. . . .', '. . . .']);
  const { delta, state: hostAfter } = applyMove(host, PLAYER_A, 0, 'R', 1000);

  it('el otro cliente llega al mismo tablero aplicando solo el delta', () => {
    const r = applyDelta(host, delta);
    expect(r.ok).toBe(true);
    expect(r.state.cells).toEqual(hostAfter.cells);
    expect(r.state.version).toBe(1);
    expect(r.state.scores).toEqual([0, 0]);
  });

  it('ignora un delta que ya tiene aplicado', () => {
    expect(applyDelta(hostAfter, delta)).toEqual({ ok: false, reason: 'stale' });
  });

  it('detecta que falta una versión intermedia', () => {
    expect(applyDelta(host, { ...delta, v: 2 })).toEqual({ ok: false, reason: 'gap' });
  });

  it('un delta end acaba la partida con el ganador y el motivo', () => {
    const end = { v: 1, t: 'end', p: 0, c: [], s: [10, 4], w: PLAYER_A, r: 'time' };
    const r = applyDelta(createState(), end);
    expect(r.state.status).toBe('finished');
    expect(r.state.result).toEqual({ winner: PLAYER_A, reason: 'time' });
    expect(r.state.scores).toEqual([10, 4]);
    expect(r.state.cells[0]).toBe(cell(PLAYER_A, 1));
  });
});
