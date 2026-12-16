// Partidas, jugadas y ranking por la API REST de Supabase (PostgREST).

const RETURN_ROW = { Prefer: 'return=representation' };
const RETURN_NONE = { Prefer: 'return=minimal' };

const eq = (value) => `eq.${encodeURIComponent(value)}`;

/** Una fila de game_moves por cada delta: el mismo objeto que viaja por el WebSocket. */
export const deltaToRow = (gameId, d) => ({ game_id: gameId, version: d.v, player: d.p, kind: d.t, delta: d });

export function createGamesApi(rest) {
  const get = (path) => rest.request(path);
  const first = (rows) => rows[0] ?? null;

  return {
    /** Crea una partida en espera. La semilla del azar la elige el anfitrión. */
    async createGame(hostId, seed) {
      const rows = await rest.request('/rest/v1/games', {
        method: 'POST',
        body: { host_id: hostId, seed },
        headers: RETURN_ROW,
      });
      return rows[0];
    },

    /**
     * Partidas que esperan rival, con el nombre del anfitrión, de la más nueva a
     * la más vieja. Con `since` (fecha ISO) solo las creadas desde entonces, así
     * no salen partidas olvidadas de alguien que cerró el navegador.
     */
    listWaiting({ since } = {}) {
      const from = since ? `&created_at=gte.${encodeURIComponent(since)}` : '';
      return get(`/rest/v1/games?status=eq.waiting${from}&select=id,created_at,host_id,host:profiles!host_id(username)&order=created_at.desc`);
    },

    async getGame(id) {
      return first(
        await get(`/rest/v1/games?id=${eq(id)}&select=*,host:profiles!host_id(username),guest:profiles!guest_id(username)`),
      );
    },

    /**
     * Unirse sin carreras: el PATCH solo cambia la fila si sigue en espera y sin
     * invitado. Si otra persona se ha unido antes, no se cambia ninguna fila y
     * devuelve null («Partida ya ocupada»).
     */
    async joinGame(id, guestId, startedAt) {
      const rows = await rest.request(`/rest/v1/games?id=${eq(id)}&status=eq.waiting&guest_id=is.null`, {
        method: 'PATCH',
        body: { guest_id: guestId, status: 'playing', started_at: startedAt },
        headers: RETURN_ROW,
      });
      return first(rows);
    },

    /** El anfitrión cancela una partida que sigue en espera (nadie se ha unido). */
    cancelGame(id, endedAt) {
      return rest.request(`/rest/v1/games?id=${eq(id)}&status=eq.waiting`, {
        method: 'PATCH',
        body: { status: 'abandoned', ended_at: endedAt },
        headers: RETURN_NONE,
      });
    },

    /** Foto del tablero: la guarda el anfitrión cada 5 s. */
    saveSnapshot(id, { board, version, scores }) {
      return rest.request(`/rest/v1/games?id=${eq(id)}`, {
        method: 'PATCH',
        body: { board, board_version: version, score_host: scores[0], score_guest: scores[1] },
        headers: RETURN_NONE,
      });
    },

    /**
     * Registro de jugadas en lote (un POST con un array). Si se reintenta un
     * lote, las versiones ya guardadas se ignoran gracias a la clave primaria.
     */
    async saveMoves(gameId, deltas) {
      if (deltas.length === 0) return null;
      return rest.request('/rest/v1/game_moves', {
        method: 'POST',
        body: deltas.map((d) => deltaToRow(gameId, d)),
        headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' },
      });
    },

    /** Resultado final. status es 'finished' o 'abandoned'; winnerId null = empate. */
    finishGame(id, { status, winnerId, board, version, scores, endedAt }) {
      return rest.request(`/rest/v1/games?id=${eq(id)}`, {
        method: 'PATCH',
        body: {
          status,
          winner_id: winnerId,
          board,
          board_version: version,
          score_host: scores[0],
          score_guest: scores[1],
          ended_at: endedAt,
        },
        headers: RETURN_NONE,
      });
    },

    getRanking(limit = 20) {
      return get(`/rest/v1/ranking?select=*&order=position.asc&limit=${limit}`);
    },

    async getProfile(id) {
      return first(await get(`/rest/v1/profiles?id=${eq(id)}&select=*`));
    },
  };
}
