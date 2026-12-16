import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPractice, BOT_EVERY_MS, BOT_NAME, PRACTICE_COUNTDOWN_MS, PRACTICE_TICK_MS } from '../src/game/practice.js';
import { fromRows, DURATION_MS, NEUTRAL_EVERY_MS } from '../src/game/board.js';
import { cell, PLAYER_A, PLAYER_B } from '../src/game/cell.js';

const T0 = 1_000_000;
const A = PLAYER_A;
const B = PLAYER_B;

/** 8×8 a partir de un dibujo de las primeras filas; el resto vacío. */
function board(...rows) {
  const full = [...rows, ...Array(8 - rows.length).fill('. . . . . . . .')];
  return fromRows(full).cells;
}

function setup(options = {}) {
  const events = [];
  const game = createPractice({ seed: 42, ...options });
  game.onChange((type, detail) => events.push({ type, detail }));
  return { game, events, types: () => events.map((e) => e.type) };
}

/** Partida empezada y con la cuenta atrás terminada. */
function started(options) {
  const t = setup(options);
  t.game.start();
  vi.advanceTimersByTime(PRACTICE_COUNTDOWN_MS);
  return t;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

describe('createPractice', () => {
  it('el jugador es A y el bot hace de rival siempre conectado', () => {
    const { game } = setup();
    expect(game.role).toBe('host');
    expect(game.player).toBe(A);
    expect(game.view()).toEqual({
      phase: 'waiting', state: null, role: 'host', player: A, opponentPresent: true, opponentName: BOT_NAME, now: T0,
    });
    expect(game.move(0, 'R')).toEqual({ ok: false, reason: 'not-playing' });
  });

  it('start crea la partida con cuenta atrás y avisa', () => {
    const { game, types } = setup();
    expect(game.start()).toBe(game);
    expect(types()).toEqual(['sync']);
    expect(game.view().phase).toBe('countdown');
    expect(game.view().state.startedAt).toBe(T0 + PRACTICE_COUNTDOWN_MS);
    expect(game.move(0, 'D')).toEqual({ ok: false, reason: 'countdown' });
    vi.advanceTimersByTime(PRACTICE_COUNTDOWN_MS);
    expect(game.view().phase).toBe('playing');
    game.destroy();
  });

  it('el jugador mueve al momento; si el movimiento no vale, devuelve el motivo', () => {
    const { game, events } = started();
    expect(game.move(0, 'D')).toEqual({ ok: true });
    expect(game.view().state.cells[56]).toBe(cell(A, 1));
    expect(events.at(-1)).toMatchObject({ type: 'delta', detail: { t: 'move', p: A } });
    expect(game.move(63, 'L')).toEqual({ ok: false, reason: 'not-yours' });
    game.destroy();
  });

  it('el bot mueve cada cierto tiempo, empezando cuando acaba la cuenta atrás', () => {
    const { game, events } = started();
    const botMoves = () => events.filter((e) => e.type === 'delta' && e.detail.t === 'move' && e.detail.p === B).length;
    vi.advanceTimersByTime(BOT_EVERY_MS - PRACTICE_TICK_MS);
    expect(botMoves()).toBe(0);
    vi.advanceTimersByTime(PRACTICE_TICK_MS);
    expect(botMoves()).toBe(1);
    vi.advanceTimersByTime(BOT_EVERY_MS);
    expect(botMoves()).toBe(2);
    game.destroy();
  });

  it('se puede hacer al bot más rápido', () => {
    const { game, events } = started({ botEveryMs: 200 });
    vi.advanceTimersByTime(1000);
    expect(events.filter((e) => e.type === 'delta' && e.detail.p === B).length).toBe(5);
    game.destroy();
  });

  it('las fichas aparecen con el tiempo, como en la partida online', () => {
    const { game, events } = started();
    vi.advanceTimersByTime(NEUTRAL_EVERY_MS);
    expect(events.some((e) => e.type === 'delta' && e.detail.t === 'spawn')).toBe(true);
    game.destroy();
  });

  it('si el bot no puede mover, espera a la siguiente vez', () => {
    // B encerrado entre fichas de A más grandes: ningún movimiento suyo vale.
    const cells = board('A8 B2 A8 . . . . .', '. A8 . . . . . .');
    // Su turno llega a los 500 ms, antes de que aparezca ninguna ficha nueva.
    const { game, events } = started({ cells, botEveryMs: 500 });
    vi.advanceTimersByTime(500);
    expect(events.some((e) => e.detail?.p === B)).toBe(false);
    game.destroy();
  });

  it('se acaba por tiempo: avisa del final, para y no deja mover', () => {
    // El bot no llega a mover: así nadie se queda sin gatos y acaba por tiempo, no por KO.
    const { game, types } = started({ botEveryMs: DURATION_MS * 2 });
    vi.advanceTimersByTime(DURATION_MS);
    expect(game.view().phase).toBe('finished');
    expect(game.view().state.result.reason).toBe('time');
    expect(types().at(-1)).toBe('end');
    expect(vi.getTimerCount()).toBe(0);
    expect(game.move(0, 'D')).toEqual({ ok: false, reason: 'not-playing' });
  });

  it('el jugador gana al instante formando un 1024', () => {
    const cells = board('A512 A512 . . . . . .', '. . . . . . . .', '. . . . . . . B2');
    const { game, events } = started({ cells, botEveryMs: 100_000 });
    expect(game.move(1, 'L')).toEqual({ ok: true });
    expect(events.at(-1)).toEqual({ type: 'end', detail: { winner: A, reason: 'tile' } });
  });

  it('el bot también puede ganar formando un 1024', () => {
    const cells = board('A2 . . . . . . .', '. . . . . . . .', '. . . . . . B512 B512');
    const { game, events } = started({ cells });
    vi.advanceTimersByTime(BOT_EVERY_MS);
    expect(events.at(-1)).toEqual({ type: 'end', detail: { winner: B, reason: 'tile' } });
    expect(game.view().phase).toBe('finished');
  });

  it('destroy para la partida y deja de avisar', () => {
    const fn = vi.fn();
    const { game } = setup();
    game.onChange(fn);
    game.start();
    fn.mockClear();
    game.destroy();
    vi.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('onChange devuelve cómo dejar de escuchar', () => {
    const fn = vi.fn();
    const game = createPractice({ seed: 1 });
    game.onChange(fn)();
    game.start();
    expect(fn).not.toHaveBeenCalled();
    game.destroy();
  });

  it('por defecto usa la hora real del navegador', () => {
    const game = createPractice({ seed: 1 });
    expect(game.view().now).toBe(T0);
  });
});
