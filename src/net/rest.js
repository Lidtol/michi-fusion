// Cliente HTTP mínimo para Supabase (Auth y PostgREST) sin el SDK.
// fetch entra como parámetro para poder sustituirlo por un falso en los tests.

export class ApiError extends Error {
  constructor(status, message, body = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // 0 = no se pudo conectar
    this.body = body;
  }
}

/** PostgREST devuelve { message }, y Auth { msg }, { error_description } o { error }. */
function errorMessage(body, status) {
  if (body && typeof body === 'object') {
    return body.message ?? body.msg ?? body.error_description ?? body.error ?? `HTTP ${status}`;
  }
  return `HTTP ${status}`;
}

function parse(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * @param {object} options
 * @param {string} options.url             URL del proyecto (https://xxx.supabase.co)
 * @param {string} options.apiKey          clave anon
 * @param {Function} options.fetch         implementación de fetch
 * @param {Function} [options.getToken]    devuelve el access token del usuario (o null)
 * @param {Function} [options.onUnauthorized]  intenta renovar la sesión; true si lo consigue
 */
export function createRest({ url, apiKey, fetch, getToken = async () => null, onUnauthorized = async () => false }) {
  /**
   * Hace una petición y devuelve el JSON de la respuesta (null si viene vacía).
   * Con auth: false no se envía el token del usuario (registro, login, refresh).
   * Si responde 401, renueva la sesión una vez y repite la petición.
   */
  async function request(path, { method = 'GET', body, headers = {}, auth = true, retry = true } = {}) {
    const token = auth ? await getToken() : null;
    const finalHeaders = { apikey: apiKey, ...headers };
    if (token) finalHeaders.Authorization = `Bearer ${token}`;
    if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';

    let res;
    try {
      res = await fetch(url + path, {
        method,
        headers: finalHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new ApiError(0, 'Sin conexión con el servidor', String(err));
    }

    if (res.status === 401 && auth && retry && (await onUnauthorized())) {
      return request(path, { method, body, headers, auth, retry: false });
    }

    const data = parse(await res.text());
    if (!res.ok) throw new ApiError(res.status, errorMessage(data, res.status), data);
    return data;
  }

  return { request };
}
