import { createRest } from './rest.js';
import { createAuthApi, createSession } from './auth.js';
import { createGamesApi } from './gamesApi.js';
import { createRealtime, realtimeUrl } from './realtime.js';

/**
 * Une las piezas de src/net. La interfaz lo llama una sola vez con las
 * implementaciones reales (fetch, localStorage, WebSocket) y los tests con falsas.
 */
export function createClient({ url, apiKey, fetch, storage, createSocket }) {
  let session = null;
  const rest = createRest({
    url,
    apiKey,
    fetch,
    getToken: () => session.getAccessToken(),
    onUnauthorized: () => session.refresh(),
  });
  session = createSession({ api: createAuthApi(rest), storage });
  const realtime = createRealtime({ url: realtimeUrl(url, apiKey), createSocket });

  // Cuando se renueva la sesión, los canales abiertos reciben el token nuevo.
  session.subscribe((s) => {
    if (s) realtime.setAccessToken(s.accessToken);
  });

  return { session, games: createGamesApi(rest), realtime };
}
