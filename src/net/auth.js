// Autenticación con Supabase Auth (GoTrue) por REST, y la sesión del usuario.

/** Margen para renovar el token antes de que caduque. */
export const REFRESH_MARGIN_MS = 60_000;
export const SESSION_KEY = 'michi.session';

/** Llamadas a /auth/v1. Ninguna envía el token del usuario salvo signOut. */
export function createAuthApi(rest) {
  const post = (path, body, headers) => rest.request(path, { method: 'POST', body, headers, auth: false });
  return {
    signUp: ({ email, password, username }) => post('/auth/v1/signup', { email, password, data: { username } }),
    signIn: ({ email, password }) => post('/auth/v1/token?grant_type=password', { email, password }),
    refresh: (refreshToken) => post('/auth/v1/token?grant_type=refresh_token', { refresh_token: refreshToken }),
    signOut: (accessToken) => post('/auth/v1/logout', undefined, { Authorization: `Bearer ${accessToken}` }),
  };
}

/** Convierte la respuesta de Auth en la sesión que guarda la aplicación. */
function toSession(raw, now) {
  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token,
    expiresAt: now + raw.expires_in * 1000,
    user: {
      id: raw.user.id,
      email: raw.user.email,
      username: raw.user.user_metadata?.username ?? null,
    },
  };
}

/**
 * Guarda la sesión en `storage` (localStorage en el navegador) y la renueva
 * sola antes de que caduque. `now` entra como parámetro para los tests.
 */
export function createSession({ api, storage, now = () => Date.now() }) {
  let session = load();
  let refreshing = null;
  const listeners = new Set();

  function load() {
    try {
      return JSON.parse(storage.getItem(SESSION_KEY));
    } catch {
      storage.removeItem(SESSION_KEY);
      return null;
    }
  }

  function set(next) {
    session = next;
    if (next) storage.setItem(SESSION_KEY, JSON.stringify(next));
    else storage.removeItem(SESSION_KEY);
    for (const fn of listeners) fn(next);
  }

  /** Renueva el token. Si Auth lo rechaza (4xx), cierra la sesión; si falla la red, la conserva. */
  function refresh() {
    if (!session) return Promise.resolve(false);
    refreshing ??= api
      .refresh(session.refreshToken)
      .then((raw) => {
        set(toSession(raw, now()));
        return true;
      })
      .catch((err) => {
        if (err.status >= 400 && err.status < 500) set(null);
        return false;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  return {
    current: () => session,

    /** Avisa cuando la sesión cambia (login, renovación o logout). Devuelve cómo dejar de escuchar. */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async getAccessToken() {
      if (session && now() >= session.expiresAt - REFRESH_MARGIN_MS) await refresh();
      return session?.accessToken ?? null;
    },

    refresh,

    async signIn(credentials) {
      set(toSession(await api.signIn(credentials), now()));
      return session;
    },

    /** Si el proyecto pide confirmar el email, Auth no devuelve sesión todavía. */
    async signUp(data) {
      const raw = await api.signUp(data);
      if (!raw.access_token) return { needsConfirmation: true };
      set(toSession(raw, now()));
      return { needsConfirmation: false };
    },

    /** Cierra la sesión aunque falle la llamada al servidor. */
    async signOut() {
      try {
        if (session) await api.signOut(session.accessToken);
      } catch {
        // El token caduca solo; lo importante es borrarlo del navegador.
      } finally {
        set(null);
      }
    },
  };
}
