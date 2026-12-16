import { describe, it, expect } from 'vitest';
import { createClient } from '../src/net/client.js';
import { fakeFetch, fakeSocketFactory, fakeStorage, response } from './helpers/fakes.js';

const authResponse = (token) => ({
  access_token: token,
  refresh_token: `r-${token}`,
  expires_in: 3600,
  user: { id: 'u1', email: 'a@b.c', user_metadata: { username: 'michi' } },
});

function setup(...responses) {
  const fetch = fakeFetch(...responses);
  const { createSocket, sockets } = fakeSocketFactory();
  const client = createClient({ url: 'https://demo.supabase.co', apiKey: 'k', fetch, storage: fakeStorage(), createSocket });
  return { client, fetch, sockets };
}

describe('createClient', () => {
  it('las peticiones a la base de datos llevan el token de la sesión', async () => {
    const { client, fetch } = setup(response(200, authResponse('jwt-1')), response(200, []));
    await client.session.signIn({ email: 'a@b.c', password: 'x' });
    await client.games.listWaiting();
    expect(fetch.call(1).headers.Authorization).toBe('Bearer jwt-1');
  });

  it('un 401 renueva la sesión con el refresh token y repite la petición', async () => {
    const { client, fetch } = setup(
      response(200, authResponse('jwt-1')),
      response(401, { message: 'JWT expired' }),
      response(200, authResponse('jwt-2')),
      response(200, [{ username: 'michi' }]),
    );
    await client.session.signIn({});
    expect(await client.games.getRanking()).toEqual([{ username: 'michi' }]);
    expect(fetch.call(2).body).toEqual({ refresh_token: 'r-jwt-1' });
    expect(fetch.call(3).headers.Authorization).toBe('Bearer jwt-2');
  });

  it('el WebSocket usa la URL de Realtime del proyecto y recibe el token renovado', async () => {
    const { client, sockets } = setup(response(200, authResponse('jwt-1')), response(200, authResponse('jwt-2')));
    await client.session.signIn({});
    const ch = client.realtime.channel('game:g1', { accessToken: 'jwt-1' }).join();
    sockets[0].open();
    sockets[0].receive({ topic: ch.topic, event: 'phx_reply', ref: sockets[0].last().ref, payload: { status: 'ok', response: {} } });
    expect(sockets[0].url).toBe('wss://demo.supabase.co/realtime/v1/websocket?apikey=k&vsn=1.0.0');

    await client.session.refresh();
    expect(sockets[0].last()).toMatchObject({ event: 'access_token', payload: { access_token: 'jwt-2' } });

    await client.session.signOut();
    expect(sockets[0].last().event).toBe('access_token');
  });
});
