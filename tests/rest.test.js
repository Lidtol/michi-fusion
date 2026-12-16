import { describe, it, expect, vi } from 'vitest';
import { createRest, ApiError } from '../src/net/rest.js';
import { fakeFetch, response } from './helpers/fakes.js';

const URL = 'https://demo.supabase.co';
const KEY = 'anon-key';

describe('createRest: cabeceras', () => {
  it('envía la apikey y el token del usuario, y devuelve el JSON', async () => {
    const fetch = fakeFetch(response(200, [{ id: 1 }]));
    const rest = createRest({ url: URL, apiKey: KEY, fetch, getToken: async () => 'user-jwt' });
    expect(await rest.request('/rest/v1/games')).toEqual([{ id: 1 }]);
    expect(fetch.call()).toEqual({
      url: `${URL}/rest/v1/games`,
      method: 'GET',
      headers: { apikey: KEY, Authorization: 'Bearer user-jwt' },
      body: undefined,
    });
  });

  it('sin sesión no envía Authorization', async () => {
    const fetch = fakeFetch(response(200, []));
    await createRest({ url: URL, apiKey: KEY, fetch }).request('/rest/v1/ranking');
    expect(fetch.call().headers).toEqual({ apikey: KEY });
  });

  it('con cuerpo envía JSON y respeta las cabeceras extra', async () => {
    const fetch = fakeFetch(response(201, [{ id: 'g1' }]));
    const rest = createRest({ url: URL, apiKey: KEY, fetch });
    await rest.request('/rest/v1/games', { method: 'POST', body: { seed: 1 }, headers: { Prefer: 'return=representation' } });
    const call = fetch.call();
    expect(call.method).toBe('POST');
    expect(call.body).toEqual({ seed: 1 });
    expect(call.headers).toEqual({ apikey: KEY, Prefer: 'return=representation', 'Content-Type': 'application/json' });
  });

  it('con auth: false no pide el token', async () => {
    const getToken = vi.fn(async () => 'user-jwt');
    const fetch = fakeFetch(response(200, {}));
    await createRest({ url: URL, apiKey: KEY, fetch, getToken }).request('/auth/v1/signup', { auth: false });
    expect(getToken).not.toHaveBeenCalled();
    expect(fetch.call().headers.Authorization).toBeUndefined();
  });

  it('una respuesta vacía (204) devuelve null', async () => {
    const fetch = fakeFetch(response(204));
    expect(await createRest({ url: URL, apiKey: KEY, fetch }).request('/x', { method: 'PATCH' })).toBeNull();
  });
});

describe('createRest: 401 y renovación de sesión', () => {
  it('renueva la sesión y repite la petición una vez', async () => {
    const tokens = ['viejo', 'nuevo'];
    const fetch = fakeFetch(response(401, { message: 'JWT expired' }), response(200, [1]));
    const onUnauthorized = vi.fn(async () => true);
    const rest = createRest({ url: URL, apiKey: KEY, fetch, getToken: async () => tokens.shift(), onUnauthorized });
    expect(await rest.request('/rest/v1/games')).toEqual([1]);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetch.call(1).headers.Authorization).toBe('Bearer nuevo');
  });

  it('si no puede renovar, lanza el 401', async () => {
    const fetch = fakeFetch(response(401, { message: 'JWT expired' }));
    const rest = createRest({ url: URL, apiKey: KEY, fetch, onUnauthorized: async () => false });
    await expect(rest.request('/x')).rejects.toMatchObject({ status: 401, message: 'JWT expired' });
  });

  it('si después de renovar vuelve a dar 401, no entra en bucle', async () => {
    const fetch = fakeFetch(response(401, {}), response(401, {}));
    const onUnauthorized = vi.fn(async () => true);
    const rest = createRest({ url: URL, apiKey: KEY, fetch, onUnauthorized });
    await expect(rest.request('/x')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('sin onUnauthorized, el 401 se lanza directamente', async () => {
    const fetch = fakeFetch(response(401, {}));
    await expect(createRest({ url: URL, apiKey: KEY, fetch }).request('/x')).rejects.toMatchObject({ status: 401 });
  });

  it('con auth: false un 401 no intenta renovar', async () => {
    const onUnauthorized = vi.fn(async () => true);
    const fetch = fakeFetch(response(401, { msg: 'no' }));
    const rest = createRest({ url: URL, apiKey: KEY, fetch, onUnauthorized });
    await expect(rest.request('/auth/v1/token', { auth: false })).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('createRest: errores', () => {
  it.each([
    [{ message: 'de PostgREST' }, 'de PostgREST'],
    [{ msg: 'de Auth' }, 'de Auth'],
    [{ error_description: 'Invalid login credentials' }, 'Invalid login credentials'],
    [{ error: 'invalid_grant' }, 'invalid_grant'],
    [{ code: '23505' }, 'HTTP 409'],
    ['texto que no es JSON', 'HTTP 409'],
  ])('saca el mensaje de error de %j', async (body, message) => {
    const fetch = fakeFetch(response(409, body));
    const err = await createRest({ url: URL, apiKey: KEY, fetch }).request('/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.name).toBe('ApiError');
    expect(err.status).toBe(409);
    expect(err.message).toBe(message);
    expect(err.body).toEqual(body);
  });

  it('un error sin cuerpo guarda body = null', async () => {
    const fetch = fakeFetch(response(500));
    const err = await createRest({ url: URL, apiKey: KEY, fetch }).request('/x').catch((e) => e);
    expect(err.message).toBe('HTTP 500');
    expect(err.body).toBeNull();
  });

  it('si no hay red, lanza un ApiError con status 0', async () => {
    const fetch = fakeFetch(new TypeError('Failed to fetch'));
    const err = await createRest({ url: URL, apiKey: KEY, fetch }).request('/x').catch((e) => e);
    expect(err).toMatchObject({ status: 0, message: 'Sin conexión con el servidor', body: 'TypeError: Failed to fetch' });
  });

  it('ApiError tiene body = null por defecto', () => {
    expect(new ApiError(400, 'x').body).toBeNull();
  });
});
