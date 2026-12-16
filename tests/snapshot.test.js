import { describe, it, expect } from 'vitest';
import { createState } from '../src/game/board.js';
import { fromSnapshot, toSnapshot } from '../src/game/snapshot.js';

describe('snapshot', () => {
  it('convierte el estado en JSON y lo recupera igual', () => {
    const state = { ...createState({ seed: 7, startedAt: 1000 }), scores: [4, 8], lastMoveAt: [1200, null] };
    const snap = toSnapshot(state);
    expect(typeof snap.cells).toBe('string');
    const back = fromSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(back).toEqual(state);
    expect(back.cells).toBeInstanceOf(Uint8Array);
  });

  it('no comparte listas con el original', () => {
    const state = createState();
    const snap = toSnapshot(state);
    snap.scores[0] = 99;
    snap.lastMoveAt[0] = 5;
    expect(state.scores).toEqual([0, 0]);
    expect(state.lastMoveAt).toEqual([null, null]);
    const back = fromSnapshot(snap);
    back.scores[1] = 1;
    expect(snap.scores[1]).toBe(0);
  });
});
