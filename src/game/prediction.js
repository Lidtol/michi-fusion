import { applyMove } from './rules.js';

// Predicción optimista del invitado. El invitado no espera a que el árbitro le
// conteste para ver su movimiento: guarda las intenciones enviadas que aún no
// tienen respuesta (`pending`) y pinta el último estado confirmado con esas
// intenciones aplicadas encima. Cuando llega el delta o el rechazo, la
// intención sale de la lista y el dibujo se recalcula desde lo confirmado.

/**
 * Estado que se dibuja: el confirmado más las intenciones pendientes del jugador.
 * Las que ya no son válidas (por ejemplo, porque el rival se comió la ficha) se
 * saltan. La pausa de 150 ms no se comprueba aquí (lastMoveAt queda vacío): las
 * horas del árbitro y del invitado no coinciden, y quien decide es el árbitro.
 */
export function predict(confirmed, pending, player, now) {
  let state = { ...confirmed, lastMoveAt: [null, null] };
  for (const { from, dir } of pending) {
    const r = applyMove(state, player, from, dir, now);
    if (r.ok) state = { ...r.state, lastMoveAt: [null, null] };
  }
  return state;
}
