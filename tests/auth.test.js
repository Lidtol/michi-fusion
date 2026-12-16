import { describe, it, expect, vi } from 'vitest';
import { createAuthApi, createSession, REFRESH_MARGIN_MS, SESSION_KEY } from '../src/net/auth.js';
import { ApiError } from '../src/net/rest.js';
import { fakeStorage } from './helpers/fakes.js';

/** Respuesta de Auth con sesión. */
const authResponse = (token = 'jwt-1', username = 'michi') => ({
  access_token: token,
  refresh_token: `refresh-${token}`,
  expires_in: 3600,
  user: { id: 'u1', email: 'a@b.c', user_metadata: username ? { username } : {} },
});

describe('createAuthApi', () => {
  const rest = { request: vi.fn(async () => ({})) };
  const api = createAuthApi(rest);
  const lastCall = () => rest.request.mock.calls.at(-1);

  it('registro con el nombre de usuario en los metadatos', async () => {
    await api.signUp({ email: 'a@b.c', password: 'secreta', username: 'michi' });
    expect(lastCall()).toEqual([
      '/auth/v1/signup',
      { method: 'POST', body: { email: 'a@b.c', password: 'secreta', data: { username: 'michi' } }, headers: undefined, auth: false },
    ]);
  });

  it('login con contraseña', async () => {
    await api.signIn({ email: 'a@b.c', password: 'secreta' });
    expect(lastCall()[0]).toBe('/auth/v1/token?grant_type=password');
    expect(lastCall()[1].body).toEqual({ email: 'a@b.c', password: 'secreta' });
  });

  it('renovar con el refresh token', async () => {
    await api.refresh('r1');
    expect(lastCall()[0]).toBe('/auth/v1/token?grant_type=refresh_token');
    expect(lastCall()[1].body).toEqual({ refresh_token: 'r1' });
  });

  it('logout con el token del usuario', async () => {
    await api.signOut('jwt-1');
    expect(lastCall()).toEqual([
      '/auth/v1/logout',
      { method: 'POST', body: undefined, headers: { Authorization: 'Bearer jwt-1' }, auth: false },
    ]);
  });
});

/** API de Auth falsa con funciones espía. */
function fakeApi(overrides = {}) {
  return {
    signUp: vi.fn(async () => authResponse()),
    signIn: vi.fn(async () => authResponse()),
    refresh: vi.fn(async () => authResponse('jwt-2')),
    signOut: vi.fn(async () => null),
    ...overrides,
  };
}

describe('createSession', () => {
  it('empieza sin sesión y sin token', async () => {
    const session = createSession({ api: fakeApi(), storage: fakeStorage() });
    expect(session.current()).toBeNull();
    expect(await session.getAccessToken()).toBeNull();
  });

  it('el login guarda la sesión en storage con la hora de caducidad', async () => {
    const storage = fakeStorage();
    const session = createSession({ api: fakeApi(), storage, now: () => 1000 });
    const s = await session.signIn({ email: 'a@b.c', password: 'x' });
    expect(s).toEqual({
      accessToken: 'jwt-1',
      refreshToken: 'refresh-jwt-1',
      expiresAt: 1000 + 3600 * 1000,
      user: { id: 'u1', email: 'a@b.c', username: 'michi' },
    });
    expect(JSON.parse(storage.getItem(SESSION_KEY))).toEqual(s);
  });

  it('si el usuario no tiene nombre en los metadatos, username es null', async () => {
    const session = createSession({ api: fakeApi({ signIn: async () => authResponse('t', null) }), storage: fakeStorage() });
    expect((await session.signIn({})).user.username).toBeNull();
  });

  it('recupera la sesión guardada al recargar la página', () => {
    const saved = { accessToken: 't', refreshToken: 'r', expiresAt: 9e12, user: { id: 'u1' } };
    const session = createSession({ api: fakeApi(), storage: fakeStorage({ [SESSION_KEY]: JSON.stringify(saved) }) });
    expect(session.current()).toEqual(saved);
  });

  it('si lo guardado está corrupto, lo borra y empieza sin sesión', () => {
    const storage = fakeStorage({ [SESSION_KEY]: '{no es json' });
    const session = createSession({ api: fakeApi(), storage });
    expect(session.current()).toBeNull();
    expect(storage.getItem(SESSION_KEY)).toBeNull();
  });

  it('avisa a los suscriptores de cada cambio y deja de avisar al desuscribirse', async () => {
    const session = createSession({ api: fakeApi(), storage: fakeStorage() });
    const fn = vi.fn();
    const off = session.subscribe(fn);
    await session.signIn({});
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'jwt-1' }));
    off();
    await session.signOut();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  describe('renovación del token', () => {
    async function loggedIn(api, clock) {
      const session = createSession({ api, storage: fakeStorage(), now: () => clock.t });
      await session.signIn({});
      return session;
    }

    it('devuelve el token sin renovar si aún le queda tiempo', async () => {
      const api = fakeApi();
      const clock = { t: 0 };
      const session = await loggedIn(api, clock);
      clock.t = 3600 * 1000 - REFRESH_MARGIN_MS - 1;
      expect(await session.getAccessToken()).toBe('jwt-1');
      expect(api.refresh).not.toHaveBeenCalled();
    });

    it('lo renueva un minuto antes de que caduque', async () => {
      const api = fakeApi();
      const clock = { t: 0 };
      const session = await loggedIn(api, clock);
      clock.t = 3600 * 1000 - REFRESH_MARGIN_MS;
      expect(await session.getAccessToken()).toBe('jwt-2');
      expect(api.refresh).toHaveBeenCalledWith('refresh-jwt-1');
    });

    it('dos peticiones a la vez hacen una sola renovación', async () => {
      const api = fakeApi();
      const session = await loggedIn(api, { t: 0 });
      const [a, b] = await Promise.all([session.refresh(), session.refresh()]);
      expect([a, b]).toEqual([true, true]);
      expect(api.refresh).toHaveBeenCalledTimes(1);
    });

    it('si Auth rechaza el refresh token (4xx), cierra la sesión', async () => {
      const api = fakeApi({ refresh: vi.fn(async () => Promise.reject(new ApiError(400, 'Invalid Refresh Token'))) });
      const session = await loggedIn(api, { t: 0 });
      expect(await session.refresh()).toBe(false);
      expect(session.current()).toBeNull();
    });

    it('si falla la red o el servidor, conserva la sesión para reintentar', async () => {
      for (const status of [0, 500]) {
        const api = fakeApi({ refresh: vi.fn(async () => Promise.reject(new ApiError(status, 'x'))) });
        const session = await loggedIn(api, { t: 0 });
        expect(await session.refresh()).toBe(false);
        expect(session.current().accessToken).toBe('jwt-1');
      }
    });

    it('sin sesión no hay nada que renovar', async () => {
      const api = fakeApi();
      expect(await createSession({ api, storage: fakeStorage() }).refresh()).toBe(false);
      expect(api.refresh).not.toHaveBeenCalled();
    });
  });

  describe('registro', () => {
    it('si Auth devuelve sesión, entra directamente', async () => {
      const session = createSession({ api: fakeApi(), storage: fakeStorage() });
      expect(await session.signUp({ email: 'a@b.c', password: 'x', username: 'michi' })).toEqual({ needsConfirmation: false });
      expect(session.current().user.username).toBe('michi');
    });

    it('si el proyecto pide confirmar el email, no hay sesión todavía', async () => {
      const api = fakeApi({ signUp: async () => ({ id: 'u1', email: 'a@b.c' }) });
      const session = createSession({ api, storage: fakeStorage() });
      expect(await session.signUp({})).toEqual({ needsConfirmation: true });
      expect(session.current()).toBeNull();
    });
  });

  describe('logout', () => {
    it('avisa al servidor y borra la sesión', async () => {
      const api = fakeApi();
      const storage = fakeStorage();
      const session = createSession({ api, storage });
      await session.signIn({});
      await session.signOut();
      expect(api.signOut).toHaveBeenCalledWith('jwt-1');
      expect(session.current()).toBeNull();
      expect(storage.getItem(SESSION_KEY)).toBeNull();
    });

    it('borra la sesión aunque el servidor falle', async () => {
      const api = fakeApi({ signOut: vi.fn(async () => Promise.reject(new ApiError(0, 'x'))) });
      const session = createSession({ api, storage: fakeStorage() });
      await session.signIn({});
      await session.signOut();
      expect(session.current()).toBeNull();
    });

    it('sin sesión no llama al servidor', async () => {
      const api = fakeApi();
      await createSession({ api, storage: fakeStorage() }).signOut();
      expect(api.signOut).not.toHaveBeenCalled();
    });
  });
});
