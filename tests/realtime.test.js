import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createRealtime, realtimeUrl, applyPresenceDiff, HEARTBEAT_MS, RECONNECT_DELAYS,
} from '../src/net/realtime.js';
import { fakeSocketFactory } from './helpers/fakes.js';

const URL = 'wss://demo.supabase.co/realtime/v1/websocket?apikey=k&vsn=1.0.0';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Realtime con un socket falso ya abierto y un canal unido. */
function setup({ join = true, options = { accessToken: 'jwt', presenceKey: 'u1' } } = {}) {
  const { createSocket, sockets } = fakeSocketFactory();
  const rt = createRealtime({ url: URL, createSocket });
  const ch = rt.channel('game:g1', options);
  const status = vi.fn();
  ch.onStatus(status);
  const ws = () => sockets.at(-1);
  if (join) {
    ch.join();
    ws().open();
    const joinMsg = ws().last();
    ws().receive({ topic: ch.topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: joinMsg.ref });
  }
  return { rt, ch, ws, sockets, status, createSocket };
}

describe('realtimeUrl', () => {
  it('cambia https por wss y añade la apikey y la versión del protocolo', () => {
    expect(realtimeUrl('https://demo.supabase.co', 'k')).toBe(URL);
    expect(realtimeUrl('https://demo.supabase.co/', 'a b')).toBe(
      'wss://demo.supabase.co/realtime/v1/websocket?apikey=a%20b&vsn=1.0.0',
    );
    expect(realtimeUrl('http://localhost:54321', 'k')).toBe('ws://localhost:54321/realtime/v1/websocket?apikey=k&vsn=1.0.0');
  });
});

describe('applyPresenceDiff', () => {
  const a1 = { phx_ref: 'a1', name: 'michi' };
  const a2 = { phx_ref: 'a2', name: 'michi' };
  const b1 = { phx_ref: 'b1', name: 'luna' };

  it('añade los que entran sin duplicar los que ya estaban', () => {
    const s = applyPresenceDiff({ u1: { metas: [a1] } }, { joins: { u1: { metas: [a1, a2] }, u2: { metas: [b1] } } });
    expect(s).toEqual({ u1: { metas: [a1, a2] }, u2: { metas: [b1] } });
  });

  it('quita los que salen y borra la clave si no queda nadie', () => {
    const start = { u1: { metas: [a1, a2] }, u2: { metas: [b1] } };
    const s = applyPresenceDiff(start, { leaves: { u1: { metas: [a1] }, u2: { metas: [b1] }, u3: { metas: [] } } });
    expect(s).toEqual({ u1: { metas: [a2] } });
    expect(start.u2).toBeDefined();
  });
});

describe('conexión y unirse al canal', () => {
  it('unirse abre el socket y, al conectar, envía phx_join con el token', () => {
    const { ch, ws, status } = setup({ join: false });
    ch.join();
    expect(ws().url).toBe(URL);
    expect(ws().sent).toEqual([]);
    ws().open();
    expect(ws().last()).toEqual({
      topic: 'realtime:game:g1',
      event: 'phx_join',
      payload: {
        config: { broadcast: { self: false, ack: false }, presence: { enabled: true, key: 'u1' }, private: false },
        access_token: 'jwt',
      },
      ref: '1',
      join_ref: '1',
    });
    expect(status).toHaveBeenLastCalledWith('joining', undefined);
    expect(ch.state()).toBe('joining');
  });

  it('con la respuesta ok el canal queda unido', () => {
    const { ch, status, rt } = setup();
    expect(ch.state()).toBe('joined');
    expect(status).toHaveBeenLastCalledWith('joined', undefined);
    expect(rt.isConnected()).toBe(true);
  });

  it('las opciones por defecto no envían token ni clave de presencia', () => {
    const { rt, ws } = setup({ join: false });
    rt.channel('sin-opciones').join();
    ws().open();
    expect(ws().last().payload.access_token).toBeNull();
    expect(ws().last().payload.config.presence.key).toBe('');
  });

  it('si el socket ya está abierto, se une al momento', () => {
    const { rt, ws } = setup();
    rt.channel('lobby', { self: true }).join();
    expect(ws().last()).toMatchObject({ topic: 'realtime:lobby', event: 'phx_join' });
    expect(ws().last().payload.config.broadcast.self).toBe(true);
  });

  it('se puede dejar de escuchar los cambios de estado', () => {
    const { ch, ws } = setup();
    const fn = vi.fn();
    const off = ch.onStatus(fn);
    off();
    ws().receive({ topic: ch.topic, event: 'phx_close', payload: {} });
    expect(fn).not.toHaveBeenCalled();
  });

  it('pedir el mismo canal dos veces devuelve el mismo objeto', () => {
    const { rt, ch } = setup();
    expect(rt.channel('game:g1')).toBe(ch);
  });

  it('conectar dos veces no abre dos sockets', () => {
    const { rt, sockets } = setup();
    rt.connect();
    expect(sockets).toHaveLength(1);
  });

  it('un error al unirse avisa con el motivo', () => {
    const { ch, ws, status } = setup({ join: false });
    ch.join();
    ws().open();
    const ref = ws().last().ref;
    ws().receive({
      topic: ch.topic, event: 'phx_reply', ref,
      payload: { status: 'error', response: { reason: 'InvalidJWTExpiration: Token has expired' } },
    });
    expect(status).toHaveBeenLastCalledWith('error', 'InvalidJWTExpiration: Token has expired');
    expect(ch.state()).toBe('closed');
  });

  it('el error desconocido llega como texto suelto', () => {
    const { ch, ws, status } = setup({ join: false });
    ch.join();
    ws().open();
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: ws().last().ref, payload: { status: 'error', response: 'Unknown Error on Channel' } });
    expect(status).toHaveBeenLastCalledWith('error', 'Unknown Error on Channel');
  });

  it('ignora respuestas que no son de su phx_join y mensajes de otros temas', () => {
    const { ch, ws, status } = setup();
    status.mockClear();
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: '1', payload: { status: 'error', response: {} } });
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: '999', payload: { status: 'ok', response: {} } });
    ws().receive({ topic: 'realtime:otro', event: 'broadcast', payload: {} });
    expect(status).not.toHaveBeenCalled();
    expect(ch.state()).toBe('joined');
  });
});

describe('broadcast', () => {
  it('envía con el formato de Supabase', () => {
    const { ch, ws } = setup();
    ch.send('intent', { p: 2, from: 9, dir: 'R', baseV: 4 });
    expect(ws().last()).toEqual({
      topic: 'realtime:game:g1',
      event: 'broadcast',
      payload: { type: 'broadcast', event: 'intent', payload: { p: 2, from: 9, dir: 'R', baseV: 4 } },
      ref: '2',
      join_ref: '1',
    });
  });

  it('entrega cada evento a sus oyentes y deja de hacerlo al quitar el oyente', () => {
    const { ch, ws } = setup();
    const onDelta = vi.fn();
    const off = ch.on('delta', onDelta);
    ch.on('reject', vi.fn());
    const msg = { topic: ch.topic, event: 'broadcast', payload: { type: 'broadcast', event: 'delta', payload: { v: 1 } } };
    ws().receive(msg);
    ws().receive({ ...msg, payload: { ...msg.payload, event: 'sin-oyentes' } });
    expect(onDelta).toHaveBeenCalledWith({ v: 1 });
    off();
    ws().receive(msg);
    expect(onDelta).toHaveBeenCalledTimes(1);
  });

  it('varios oyentes del mismo evento reciben todos el mensaje', () => {
    const { ch, ws } = setup();
    const first = vi.fn();
    const second = vi.fn();
    ch.on('delta', first);
    ch.on('delta', second);
    ws().receive({ topic: ch.topic, event: 'broadcast', payload: { type: 'broadcast', event: 'delta', payload: { v: 2 } } });
    expect(first).toHaveBeenCalledWith({ v: 2 });
    expect(second).toHaveBeenCalledWith({ v: 2 });
  });

  it('lo que se envía antes de unirse se guarda y sale al unirse', () => {
    const { ch, ws } = setup({ join: false });
    ch.send('intent', { a: 1 });
    ch.send('intent', { a: 2 });
    ch.join();
    ws().open();
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: ws().last().ref, payload: { status: 'ok', response: {} } });
    expect(ws().sent.slice(1).map((m) => m.payload.payload)).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('si el socket se está cerrando, el mensaje se guarda en vez de perderse', () => {
    const { ch, ws } = setup();
    ws().readyState = 2; // CLOSING
    ch.send('intent', { a: 1 });
    expect(ws().sent.filter((m) => m.event === 'broadcast')).toHaveLength(0);
  });
});

describe('presence', () => {
  it('anuncia al jugador al unirse y mantiene la lista de conectados', () => {
    const { ch, ws } = setup({ join: false });
    const onPresence = vi.fn();
    ch.onPresence(onPresence);
    ch.track({ player: 2 });
    ch.join();
    ws().open();
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: ws().last().ref, payload: { status: 'ok', response: {} } });
    expect(ws().last().payload).toEqual({ type: 'presence', event: 'track', payload: { player: 2 } });

    ws().receive({ topic: ch.topic, event: 'presence_state', payload: { u1: { metas: [{ phx_ref: 'x' }] } } });
    ws().receive({ topic: ch.topic, event: 'presence_diff', payload: { joins: { u2: { metas: [{ phx_ref: 'y' }] } }, leaves: {} } });
    expect(Object.keys(ch.presence())).toEqual(['u1', 'u2']);
    expect(onPresence).toHaveBeenCalledTimes(2);
  });

  it('track con el canal ya unido se envía al momento', () => {
    const { ch, ws } = setup();
    const off = ch.onPresence(vi.fn());
    off();
    ch.track({ player: 1 });
    expect(ws().last().payload.event).toBe('track');
  });
});

describe('errores del servidor', () => {
  it('un mensaje system de error avisa con el texto; uno ok se ignora', () => {
    const { ch, ws, status } = setup();
    ws().receive({ topic: ch.topic, event: 'system', payload: { status: 'ok', message: 'Subscribed' } });
    expect(status).toHaveBeenLastCalledWith('joined', undefined);
    ws().receive({ topic: ch.topic, event: 'system', payload: { status: 'error', message: 'Too many messages per second' } });
    expect(status).toHaveBeenLastCalledWith('error', 'Too many messages per second');
  });

  it.each(['phx_error', 'phx_close'])('tras %s vuelve a unirse esperando 1, 2, 5 y 10 s', (event) => {
    const { ch, ws, status } = setup();
    const joins = () => ws().sent.filter((m) => m.event === 'phx_join').length;
    for (const [k, wait] of [...RECONNECT_DELAYS, 10_000].entries()) {
      ws().receive({ topic: ch.topic, event, payload: {} });
      expect(status).toHaveBeenLastCalledWith('closed', undefined);
      vi.advanceTimersByTime(wait - 1);
      expect(joins()).toBe(k + 1);
      vi.advanceTimersByTime(1);
      expect(joins()).toBe(k + 2);
    }
  });

  it('al volver a unirse bien, la espera vuelve a empezar en 1 s', () => {
    const { ch, ws } = setup();
    ws().receive({ topic: ch.topic, event: 'phx_error', payload: {} });
    vi.advanceTimersByTime(1000);
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: ws().last().ref, payload: { status: 'ok', response: {} } });
    ws().receive({ topic: ch.topic, event: 'phx_error', payload: {} });
    vi.advanceTimersByTime(1000);
    expect(ws().last().event).toBe('phx_join');
  });

  it('un cierre de un canal al que no se ha pedido entrar no provoca reintentos', () => {
    const { ch, ws, rt } = setup({ join: false });
    rt.connect();
    ws().open();
    ws().receive({ topic: ch.topic, event: 'phx_close', payload: {} });
    vi.advanceTimersByTime(60_000);
    expect(ws().sent.filter((m) => m.event === 'phx_join')).toHaveLength(0);
  });
});

describe('token y salida del canal', () => {
  it('con el canal unido, el token nuevo se envía con access_token', () => {
    const { rt, ws } = setup();
    rt.setAccessToken('jwt-2');
    expect(ws().last()).toMatchObject({ event: 'access_token', payload: { access_token: 'jwt-2' }, join_ref: '1' });
  });

  it('sin unir, el token nuevo se usa en el siguiente phx_join', () => {
    const { ch, ws } = setup({ join: false });
    ch.setAccessToken('jwt-2');
    ch.join();
    ws().open();
    expect(ws().sent).toHaveLength(1);
    expect(ws().last().payload.access_token).toBe('jwt-2');
  });

  it('salir envía phx_leave y olvida el canal', () => {
    const { rt, ch, ws } = setup();
    ch.leave();
    expect(ws().last()).toMatchObject({ event: 'phx_leave', payload: {}, join_ref: '1' });
    expect(ch.state()).toBe('closed');
    expect(rt.channel('game:g1')).not.toBe(ch);
  });

  it('salir de un canal cerrado no envía nada', () => {
    const { ch, ws, rt } = setup({ join: false });
    rt.connect();
    ws().open();
    ch.leave();
    expect(ws().sent).toEqual([]);
  });
});

describe('heartbeat y reconexión', () => {
  it('envía un heartbeat cada 25 s mientras el servidor responde', () => {
    const { ws } = setup();
    vi.advanceTimersByTime(HEARTBEAT_MS);
    const hb = ws().last();
    expect(hb).toEqual({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: hb.ref });
    ws().receive({ topic: 'phoenix', event: 'phx_reply', ref: 'otro', payload: { status: 'ok' } });
    ws().receive({ topic: 'phoenix', event: 'phx_reply', ref: hb.ref, payload: { status: 'ok' } });
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(ws().last().event).toBe('heartbeat');
    expect(ws().last().ref).not.toBe(hb.ref);
  });

  it('si un heartbeat queda sin respuesta, cierra y reconecta, y vuelve a unirse al canal', () => {
    const { ws, sockets, status, ch } = setup();
    ch.track({ player: 1 });
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(sockets[0].readyState).toBe(3);
    expect(status).toHaveBeenLastCalledWith('closed', undefined);
    expect(ch.state()).toBe('closed');

    vi.advanceTimersByTime(RECONNECT_DELAYS[0]);
    expect(sockets).toHaveLength(2);
    ws().open();
    expect(ws().last()).toMatchObject({ event: 'phx_join', topic: ch.topic });
    ws().receive({ topic: ch.topic, event: 'phx_reply', ref: ws().last().ref, payload: { status: 'ok', response: {} } });
    expect(ws().last().payload.event).toBe('track');
  });

  it('si la reconexión falla, espera cada vez más (hasta 10 s)', () => {
    const { ws, sockets } = setup();
    ws().close();
    for (const [k, wait] of [...RECONNECT_DELAYS, 10_000].entries()) {
      vi.advanceTimersByTime(wait - 1);
      expect(sockets).toHaveLength(k + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(k + 2);
      ws().close();
    }
  });

  it('un socket que se cierra con el canal ya cerrado no repite el aviso', () => {
    const { ch, ws, status, rt } = setup({ join: false });
    rt.connect();
    ws().open();
    ws().close();
    expect(status).not.toHaveBeenCalled();
    expect(ch.state()).toBe('closed');
  });

  it('desconectar a propósito no reconecta', () => {
    const { rt, sockets } = setup();
    rt.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(rt.isConnected()).toBe(false);
  });

  it('desconectar sin socket no falla', () => {
    const { rt } = setup({ join: false });
    expect(() => rt.disconnect()).not.toThrow();
  });
});
