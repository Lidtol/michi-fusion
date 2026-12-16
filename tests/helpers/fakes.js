import { vi } from 'vitest';

/** Respuesta HTTP falsa con lo mínimo que usa rest.js. */
export function response(status, body) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return { status, ok: status >= 200 && status < 300, text: async () => text };
}

/** fetch falso que devuelve las respuestas en orden y guarda las peticiones. */
export function fakeFetch(...responses) {
  const fn = vi.fn(async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  /** La petición número n: { url, method, headers, body (ya parseado) }. */
  fn.call = (n = 0) => {
    const [url, init] = fn.mock.calls[n];
    return { url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) };
  };
  return fn;
}

/** localStorage en memoria. */
export function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
}

/**
 * WebSocket falso: guarda lo enviado y deja simular la apertura, los mensajes
 * del servidor y el cierre. Cada instancia se añade a `sockets`.
 */
export function fakeSocketFactory() {
  const sockets = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      sockets.push(this);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
    // Métodos para el test:
    open() {
      this.readyState = 1;
      this.onopen();
    }
    receive(msg) {
      this.onmessage({ data: JSON.stringify(msg) });
    }
    last() {
      return this.sent.at(-1);
    }
  }
  return { createSocket: (url) => new FakeSocket(url), sockets };
}
