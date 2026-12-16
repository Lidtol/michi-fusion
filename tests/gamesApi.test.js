import { describe, it, expect, vi } from 'vitest';
import { createGamesApi, deltaToRow } from '../src/net/gamesApi.js';

/** rest falso: devuelve `result` y guarda las llamadas. */
function setup(result = []) {
  const rest = { request: vi.fn(async () => result) };
  return { rest, api: createGamesApi(rest), call: () => rest.request.mock.calls.at(-1) };
}

describe('gamesApi', () => {
  it('crea una partida en espera y devuelve la fila', async () => {
    const { api, call } = setup([{ id: 'g1', status: 'waiting' }]);
    expect(await api.createGame('u1', 1234)).toEqual({ id: 'g1', status: 'waiting' });
    expect(call()).toEqual([
      '/rest/v1/games',
      { method: 'POST', body: { host_id: 'u1', seed: 1234 }, headers: { Prefer: 'return=representation' } },
    ]);
  });

  it('lista las partidas en espera con el nombre del anfitrión', async () => {
    const { api, call } = setup([]);
    await api.listWaiting();
    expect(call()[0]).toBe(
      '/rest/v1/games?status=eq.waiting&select=id,created_at,host_id,host:profiles!host_id(username)&order=created_at.desc',
    );
  });

  it('puede limitar la lista a las partidas creadas desde una fecha', async () => {
    const { api, call } = setup([]);
    await api.listWaiting({ since: '2026-12-16T20:00:00.000Z' });
    expect(call()[0]).toBe(
      '/rest/v1/games?status=eq.waiting&created_at=gte.2026-12-16T20%3A00%3A00.000Z&select=id,created_at,host_id,host:profiles!host_id(username)&order=created_at.desc',
    );
  });

  it('cancela una partida solo si sigue en espera', async () => {
    const { api, call } = setup(null);
    await api.cancelGame('g1', '2026-12-16T20:05:00.000Z');
    expect(call()).toEqual([
      '/rest/v1/games?id=eq.g1&status=eq.waiting',
      { method: 'PATCH', body: { status: 'abandoned', ended_at: '2026-12-16T20:05:00.000Z' }, headers: { Prefer: 'return=minimal' } },
    ]);
  });

  it('lee una partida con los nombres de los dos jugadores, o null si no existe', async () => {
    const found = setup([{ id: 'g1' }]);
    expect(await found.api.getGame('g1')).toEqual({ id: 'g1' });
    expect(found.call()[0]).toBe(
      '/rest/v1/games?id=eq.g1&select=*,host:profiles!host_id(username),guest:profiles!guest_id(username)',
    );
    expect(await setup([]).api.getGame('nada')).toBeNull();
  });

  it('escapa el id en la URL', async () => {
    const { api, call } = setup([]);
    await api.getGame('a&b=c');
    expect(call()[0]).toContain('id=eq.a%26b%3Dc&');
  });

  describe('unirse sin carreras', () => {
    it('solo cambia la fila si sigue en espera y sin invitado', async () => {
      const { api, call } = setup([{ id: 'g1', status: 'playing' }]);
      const game = await api.joinGame('g1', 'u2', '2026-12-16T20:00:00.000Z');
      expect(game).toEqual({ id: 'g1', status: 'playing' });
      expect(call()).toEqual([
        '/rest/v1/games?id=eq.g1&status=eq.waiting&guest_id=is.null',
        {
          method: 'PATCH',
          body: { guest_id: 'u2', status: 'playing', started_at: '2026-12-16T20:00:00.000Z' },
          headers: { Prefer: 'return=representation' },
        },
      ]);
    });

    it('si otro se ha unido antes, devuelve null (partida ocupada)', async () => {
      expect(await setup([]).api.joinGame('g1', 'u2', 'x')).toBeNull();
    });
  });

  it('guarda la foto del tablero y los marcadores', async () => {
    const { api, call } = setup(null);
    await api.saveSnapshot('g1', { board: 'AAAA', version: 42, scores: [24, 8] });
    expect(call()).toEqual([
      '/rest/v1/games?id=eq.g1',
      {
        method: 'PATCH',
        body: { board: 'AAAA', board_version: 42, score_host: 24, score_guest: 8 },
        headers: { Prefer: 'return=minimal' },
      },
    ]);
  });

  describe('registro de jugadas', () => {
    const d1 = { v: 1, t: 'spawn', p: 0, c: [5, 1], s: [0, 0] };
    const d2 = { v: 2, t: 'move', p: 1, m: [0, 'R'], c: [0, 0, 3, 17], s: [0, 0] };

    it('convierte cada delta en una fila de game_moves', () => {
      expect(deltaToRow('g1', d2)).toEqual({ game_id: 'g1', version: 2, player: 1, kind: 'move', delta: d2 });
    });

    it('inserta el lote en un solo POST e ignora versiones ya guardadas', async () => {
      const { api, call } = setup(null);
      await api.saveMoves('g1', [d1, d2]);
      expect(call()).toEqual([
        '/rest/v1/game_moves',
        {
          method: 'POST',
          body: [deltaToRow('g1', d1), deltaToRow('g1', d2)],
          headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' },
        },
      ]);
    });

    it('con un lote vacío no hace ninguna petición', async () => {
      const { api, rest } = setup();
      expect(await api.saveMoves('g1', [])).toBeNull();
      expect(rest.request).not.toHaveBeenCalled();
    });
  });

  it('guarda el resultado final', async () => {
    const { api, call } = setup(null);
    await api.finishGame('g1', {
      status: 'finished',
      winnerId: 'u1',
      board: 'AAAA',
      version: 99,
      scores: [40, 12],
      endedAt: '2026-12-16T20:03:00.000Z',
    });
    expect(call()[1].body).toEqual({
      status: 'finished',
      winner_id: 'u1',
      board: 'AAAA',
      board_version: 99,
      score_host: 40,
      score_guest: 12,
      ended_at: '2026-12-16T20:03:00.000Z',
    });
  });

  it('lee el ranking (20 por defecto)', async () => {
    const { api, call } = setup([]);
    await api.getRanking();
    expect(call()[0]).toBe('/rest/v1/ranking?select=*&order=position.asc&limit=20');
    await api.getRanking(5);
    expect(call()[0]).toBe('/rest/v1/ranking?select=*&order=position.asc&limit=5');
  });

  it('lee un perfil, o null si no existe', async () => {
    expect(await setup([{ id: 'u1', username: 'michi' }]).api.getProfile('u1')).toEqual({ id: 'u1', username: 'michi' });
    expect(await setup([]).api.getProfile('u9')).toBeNull();
  });
});
