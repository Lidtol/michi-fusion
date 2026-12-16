import { describe, it, expect } from 'vitest';
import { handleIntent, tick, forfeit, finish } from '../src/game/referee.js';
import { createState, fromRows, NEUTRAL_EVERY_MS as N, OWN_EVERY_MS as O } from '../src/game/board.js';
import { applyDelta } from '../src/game/delta.js';
import { cell, PLAYER_A, PLAYER_B } from '../src/game/cell.js';

const deltas = (messages) => messages.filter((m) => m.event === 'delta').map((m) => m.payload);

describe('handleIntent', () => {
  it('acepta una intención válida y difunde el delta confirmado', () => {
    const s = createState();
    const r = handleIntent(s, { p: PLAYER_A, from: 0, dir: 'D', baseV: 0 }, 1000);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].event).toBe('delta');
    expect(r.messages[0].payload).toMatchObject({ v: 1, t: 'move', p: PLAYER_A });
    expect(r.state.version).toBe(1);
  });

  it('rechaza una intención no válida sin cambiar el estado', () => {
    const s = createState();
    const r = handleIntent(s, { p: PLAYER_B, from: 0, dir: 'D', baseV: 0 }, 1000);
    expect(r.state).toBe(s);
    expect(r.messages).toEqual([{ event: 'reject', payload: { p: PLAYER_B, baseV: 0, reason: 'not-yours' } }]);
  });

  it('la segunda de dos intenciones simultáneas se valida sobre el tablero ya cambiado', () => {
    // B llega antes: su 4 se desliza y adopta el 2 de A. Cuando llega la
    // intención de A (pensada sobre la versión 0), esa ficha ya no es suya.
    const s = fromRows(['A2 . . B4', '. . . .', '. . . .', '. . . .']);
    const first = handleIntent(s, { p: PLAYER_B, from: 3, dir: 'L', baseV: 0 }, 1000);
    expect(first.state.cells[0]).toBe(cell(PLAYER_B, 1));
    expect(first.state.cells[1]).toBe(cell(PLAYER_B, 2));
    const second = handleIntent(first.state, { p: PLAYER_A, from: 0, dir: 'R', baseV: 0 }, 1001);
    expect(second.messages).toEqual([
      { event: 'reject', payload: { p: PLAYER_A, baseV: 0, reason: 'not-yours' } },
    ]);
  });

  it('formar un 1024 acaba la partida al instante', () => {
    const s = fromRows(['A512 A512', '. B2']);
    const r = handleIntent(s, { p: PLAYER_A, from: 0, dir: 'R', baseV: 0 }, 1000);
    const [move, end] = deltas(r.messages);
    expect(move.t).toBe('move');
    expect(end).toMatchObject({ v: 2, t: 'end', w: PLAYER_A, r: 'tile' });
    expect(r.state.status).toBe('finished');
  });

  it('rechaza intenciones cuando la partida ya ha acabado', () => {
    const s = finish(createState(), { winner: 0, reason: 'time' }).state;
    const r = handleIntent(s, { p: PLAYER_A, from: 0, dir: 'D', baseV: 1 }, 1000);
    expect(r.messages[0].payload.reason).toBe('not-playing');
  });
});

describe('forfeit', () => {
  it('quien abandona pierde', () => {
    expect(forfeit(createState(), PLAYER_A).state.result).toEqual({ winner: PLAYER_B, reason: 'abandon' });
    expect(forfeit(createState(), PLAYER_B).state.result).toEqual({ winner: PLAYER_A, reason: 'abandon' });
  });

  it('no hace nada si la partida ya ha acabado', () => {
    const s = finish(createState(), { winner: 0, reason: 'time' }).state;
    expect(forfeit(s, PLAYER_A)).toEqual({ state: s, messages: [] });
  });
});

describe('tick', () => {
  it('no hace nada antes del primer reparto ni si la partida ha acabado', () => {
    const s = createState();
    expect(tick(s, N - 1).messages).toEqual([]);
    const done = finish(s, { winner: 0, reason: 'time' }).state;
    expect(tick(done, 10_000).messages).toEqual([]);
  });

  it('en cada intervalo neutral aparece una ficha neutral', () => {
    const r = tick(createState(), N);
    expect(deltas(r.messages)).toHaveLength(1);
    expect(r.state.nextNeutralAt).toBe(2 * N);
  });

  it('en el reparto propio llega una ficha para cada jugador, después de las neutrales pendientes', () => {
    const r = tick(createState({ seed: 11 }), O);
    const list = deltas(r.messages);
    const neutrals = Math.floor(O / N);
    expect(list).toHaveLength(neutrals + 2);
    expect(list.map((d) => d.v)).toEqual(list.map((_, k) => k + 1));
    expect(list.slice(0, neutrals).every((d) => (d.c[1] >> 4) === 0)).toBe(true);
    expect(list.at(-2).c[1]).toBe(cell(PLAYER_A, 1));
    expect(list.at(-1).c[1]).toBe(cell(PLAYER_B, 1));
    expect(r.state.nextOwnAt).toBe(2 * O);
  });

  it('el reparto propio llega aunque no toque el neutral', () => {
    const s = { ...createState(), nextNeutralAt: 99_000 };
    const r = tick(s, O);
    expect(deltas(r.messages)).toHaveLength(2);
  });

  it('el invitado reproduce el mismo tablero aplicando los deltas', () => {
    const host = createState({ seed: 77 });
    const r = tick(host, 2 * O);
    let guest = createState({ seed: 77 });
    for (const d of deltas(r.messages)) guest = applyDelta(guest, d).state;
    expect(guest.cells).toEqual(r.state.cells);
    expect(guest.version).toBe(r.state.version);
  });

  it('si el tablero está lleno no aparece nada, pero el reloj de repartos avanza', () => {
    const s = fromRows(['A2 B2', 'B2 A2']);
    const r = tick(s, O);
    expect(r.messages).toEqual([]);
    expect(r.state.nextNeutralAt).toBe((Math.floor(O / N) + 1) * N);
    expect(r.state.nextOwnAt).toBe(2 * O);
  });

  it('sin KO: quien se queda sin gatos recibe su gatito en el reparto y sigue jugando', () => {
    const s = { ...fromRows(['N2 .', '. B2']), nextNeutralAt: 99_000 };
    const r = tick(s, O);
    expect(r.state.status).toBe('playing');
    expect(deltas(r.messages).map((d) => d.t)).toEqual(['spawn', 'spawn']);
    expect(r.state.cells[1]).toBe(cell(PLAYER_A, 1));
  });

  it('al acabar el tiempo gana quien tiene más puntos y no hay repartos después', () => {
    // Sin repartos propios, para contar solo las dos neutrales que caben antes del final.
    const s = { ...createState({ durationMs: 2 * N + N / 2 }), nextOwnAt: 99_000, scores: [0, 6] };
    const r = tick(s, 5 * N);
    const list = deltas(r.messages);
    expect(list.filter((d) => d.t === 'spawn')).toHaveLength(2);
    expect(list.at(-1)).toMatchObject({ t: 'end', w: PLAYER_B, r: 'time' });
  });

  it('si el final coincide con un reparto, acaba sin repartir', () => {
    const s = createState({ durationMs: N });
    const list = deltas(tick(s, N).messages);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ t: 'end', w: 0, r: 'time' });
  });
});
