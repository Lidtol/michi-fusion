// Mide cuánto tarda un mensaje en ir del anfitrión al invitado. El anfitrión
// manda un «ping» con su hora, el invitado lo devuelve tal cual («pong») y la
// diferencia es el tiempo de ida y vuelta. El retraso de un sentido es la mitad.
//
// Con ese retraso el anfitrión juega en las mismas condiciones que el invitado
// (ver net/match.js): sus jugadas tardan lo mismo en llegar al árbitro y ve el
// tablero con el mismo retraso.

/** Cada cuánto manda el anfitrión un ping. */
export const PING_EVERY_MS = 2_000;
/** Tope del retraso: con más, el juego se notaría lento para el anfitrión. */
export const MAX_DELAY_MS = 250;
/** Cuántas medidas recientes se usan: la mediana ignora un pico suelto. */
export const SAMPLES = 5;

export function createLatency({ maxDelay = MAX_DELAY_MS, samples = SAMPLES } = {}) {
  const rtts = [];
  return {
    /** Añade un tiempo de ida y vuelta en ms. Ignora valores imposibles. */
    add(rtt) {
      if (!Number.isFinite(rtt) || rtt < 0) return;
      rtts.push(rtt);
      if (rtts.length > samples) rtts.shift();
    },

    /** Retraso de un sentido: la mitad de la mediana, redondeada y con tope. 0 si aún no hay medidas. */
    delay() {
      if (rtts.length === 0) return 0;
      const sorted = [...rtts].sort((a, b) => a - b);
      return Math.min(maxDelay, Math.round(sorted[Math.floor(sorted.length / 2)] / 2));
    },
  };
}
