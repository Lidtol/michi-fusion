// Cliente de Supabase Realtime con WebSocket nativo (sin SDK), protocolo
// Phoenix vsn 1.0.0: cada mensaje es un JSON { topic, event, payload, ref, join_ref }.
//
// - Canal de la partida: tema "realtime:game:<id>", se une con phx_join.
// - Broadcast: los mensajes van de cliente a cliente sin tocar la base de datos.
// - Presence: el servidor avisa de quién está conectado (para la regla de abandono).
// - Heartbeat cada 25 s; si el anterior no tuvo respuesta, se da la conexión por muerta.
// - Si la conexión se corta, se reconecta esperando 1, 2, 5 y 10 s, y se vuelve a unir a los canales.

export const HEARTBEAT_MS = 25_000;
export const RECONNECT_DELAYS = [1_000, 2_000, 5_000, 10_000];
const OPEN = 1;

/** https://xxx.supabase.co → wss://xxx.supabase.co/realtime/v1/websocket?apikey=…&vsn=1.0.0 */
export function realtimeUrl(supabaseUrl, apiKey) {
  const base = supabaseUrl.replace(/^http/, 'ws').replace(/\/$/, '');
  return `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(apiKey)}&vsn=1.0.0`;
}

const delayFor = (attempt) => RECONNECT_DELAYS[Math.min(attempt, RECONNECT_DELAYS.length - 1)];

/** Aplica un presence_diff al estado { clave: { metas: [...] } } y devuelve uno nuevo. */
export function applyPresenceDiff(state, { joins = {}, leaves = {} }) {
  const next = { ...state };
  for (const [key, { metas }] of Object.entries(joins)) {
    const known = new Set((next[key]?.metas ?? []).map((m) => m.phx_ref));
    next[key] = { metas: [...(next[key]?.metas ?? []), ...metas.filter((m) => !known.has(m.phx_ref))] };
  }
  for (const [key, { metas }] of Object.entries(leaves)) {
    if (!next[key]) continue;
    const gone = new Set(metas.map((m) => m.phx_ref));
    const left = next[key].metas.filter((m) => !gone.has(m.phx_ref));
    if (left.length > 0) next[key] = { metas: left };
    else delete next[key];
  }
  return next;
}

/**
 * @param {object} options
 * @param {string} options.url               URL del WebSocket (ver realtimeUrl)
 * @param {Function} options.createSocket    (url) => WebSocket; en los tests, un socket falso
 */
export function createRealtime({ url, createSocket }) {
  let socket = null;
  let ref = 0;
  let heartbeatTimer = null;
  let pendingHeartbeat = null;
  let reconnectTimer = null;
  let attempts = 0;
  let manualClose = false;
  const channels = new Map();

  const nextRef = () => String(++ref);
  const isOpen = () => socket !== null && socket.readyState === OPEN;

  function push(message) {
    if (!isOpen()) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function startHeartbeat() {
    pendingHeartbeat = null;
    heartbeatTimer = setInterval(() => {
      if (pendingHeartbeat !== null) {
        // El servidor no contestó al anterior: la conexión está muerta.
        socket.close();
        return;
      }
      pendingHeartbeat = nextRef();
      push({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: pendingHeartbeat });
    }, HEARTBEAT_MS);
  }

  function onMessage(event) {
    const msg = JSON.parse(event.data);
    if (msg.topic === 'phoenix') {
      if (msg.ref === pendingHeartbeat) pendingHeartbeat = null;
      return;
    }
    channels.get(msg.topic)?.handle(msg);
  }

  function onClose() {
    clearInterval(heartbeatTimer);
    socket = null;
    for (const ch of channels.values()) ch.socketClosed();
    if (!manualClose) {
      reconnectTimer = setTimeout(connect, delayFor(attempts));
      attempts++;
    }
  }

  function connect() {
    if (socket) return;
    manualClose = false;
    socket = createSocket(url);
    socket.onopen = () => {
      attempts = 0;
      startHeartbeat();
      for (const ch of channels.values()) ch.socketOpened();
    };
    socket.onmessage = onMessage;
    socket.onclose = onClose;
  }

  function disconnect() {
    manualClose = true;
    clearTimeout(reconnectTimer);
    if (socket) socket.close();
  }

  /**
   * Canal de un tema. Opciones: accessToken (JWT del usuario), presenceKey
   * (por ejemplo el id del usuario), self (recibir los propios broadcast).
   */
  function channel(name, { accessToken = null, presenceKey = '', self = false } = {}) {
    const topic = `realtime:${name}`;
    if (channels.has(topic)) return channels.get(topic).api;

    let state = 'closed'; // closed | joining | joined
    let wantsJoin = false;
    let joinRef = null;
    let token = accessToken;
    let tracked = null;
    let presence = {};
    let rejoinTimer = null;
    let rejoinAttempts = 0;
    const buffer = [];
    const listeners = new Map();
    const statusListeners = new Set();
    const presenceListeners = new Set();

    const emitStatus = (status, detail) => statusListeners.forEach((fn) => fn(status, detail));
    const emitPresence = () => presenceListeners.forEach((fn) => fn(presence));
    const message = (event, payload) => ({ topic, event, payload, ref: nextRef(), join_ref: joinRef });

    function sendJoin() {
      state = 'joining';
      joinRef = nextRef();
      const payload = {
        config: { broadcast: { self, ack: false }, presence: { enabled: true, key: presenceKey }, private: false },
        access_token: token,
      };
      push({ topic, event: 'phx_join', payload, ref: joinRef, join_ref: joinRef });
      emitStatus('joining');
    }

    function sendTrack() {
      push(message('presence', { type: 'presence', event: 'track', payload: tracked }));
    }

    // leave() y el cierre del socket cancelan este temporizador, así que cuando
    // salta seguimos queriendo estar dentro y la conexión está abierta.
    function scheduleRejoin() {
      clearTimeout(rejoinTimer);
      rejoinTimer = setTimeout(sendJoin, delayFor(rejoinAttempts));
      rejoinAttempts++;
    }

    function joined() {
      state = 'joined';
      rejoinAttempts = 0;
      if (tracked) sendTrack();
      while (buffer.length > 0) {
        const { event, payload } = buffer.shift();
        push(message('broadcast', { type: 'broadcast', event, payload }));
      }
      emitStatus('joined');
    }

    function handle(msg) {
      const { event, payload } = msg;
      if (event === 'phx_reply' && msg.ref === joinRef && state === 'joining') {
        if (payload.status === 'ok') joined();
        else {
          state = 'closed';
          emitStatus('error', payload.response?.reason ?? payload.response);
        }
      } else if (event === 'broadcast') {
        listeners.get(payload.event)?.forEach((fn) => fn(payload.payload));
      } else if (event === 'presence_state') {
        presence = payload;
        emitPresence();
      } else if (event === 'presence_diff') {
        presence = applyPresenceDiff(presence, payload);
        emitPresence();
      } else if (event === 'system' && payload.status === 'error') {
        emitStatus('error', payload.message);
      } else if (event === 'phx_error' || event === 'phx_close') {
        // El canal se ha cerrado en el servidor. Si no lo hemos pedido, volvemos a entrar.
        state = 'closed';
        emitStatus('closed');
        if (wantsJoin) scheduleRejoin();
      }
    }

    const api = {
      topic,

      /** Escucha un evento de broadcast (intent, delta, reject, sync, end…). */
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(fn);
        return () => listeners.get(event).delete(fn);
      },

      onStatus(fn) {
        statusListeners.add(fn);
        return () => statusListeners.delete(fn);
      },

      /** Recibe el estado de presencia completo cada vez que cambia. */
      onPresence(fn) {
        presenceListeners.add(fn);
        return () => presenceListeners.delete(fn);
      },

      presence: () => presence,
      state: () => state,

      join() {
        wantsJoin = true;
        if (isOpen()) sendJoin();
        else connect();
        return api;
      },

      leave() {
        wantsJoin = false;
        clearTimeout(rejoinTimer);
        if (state !== 'closed') push(message('phx_leave', {}));
        state = 'closed';
        channels.delete(topic);
      },

      /** Envía un broadcast. Si el canal aún no está unido, se guarda y se envía al unirse. */
      send(event, payload) {
        if (state === 'joined' && push(message('broadcast', { type: 'broadcast', event, payload }))) return;
        buffer.push({ event, payload });
      },

      /** Anuncia este cliente en Presence. Se repite solo tras cada reconexión. */
      track(meta) {
        tracked = meta;
        if (state === 'joined') sendTrack();
      },

      /** Cambia el token del canal (cuando la sesión se renueva). */
      setAccessToken(next) {
        token = next;
        if (state === 'joined') push(message('access_token', { access_token: next }));
      },
    };

    channels.set(topic, {
      api,
      handle,
      socketOpened() {
        if (wantsJoin) sendJoin();
      },
      socketClosed() {
        clearTimeout(rejoinTimer);
        if (state !== 'closed') {
          state = 'closed';
          emitStatus('closed');
        }
      },
      setAccessToken: api.setAccessToken,
    });
    return api;
  }

  return {
    connect,
    disconnect,
    channel,
    isConnected: isOpen,
    /** Pasa un token nuevo a todos los canales abiertos. */
    setAccessToken(token) {
      for (const ch of channels.values()) ch.setAccessToken(token);
    },
  };
}
