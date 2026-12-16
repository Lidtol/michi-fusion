import { fromBase64, toBase64 } from './board.js';

// Foto completa del estado para enviarla por el canal (mensaje 'sync'). Es la
// que recibe quien entra a la partida o quien ha perdido algún delta.
// El tablero va en base64 porque un Uint8Array no sobrevive a JSON.stringify.

export function toSnapshot(state) {
  return { ...state, cells: toBase64(state.cells), scores: [...state.scores], lastMoveAt: [...state.lastMoveAt] };
}

export function fromSnapshot(snap) {
  return { ...snap, cells: fromBase64(snap.cells), scores: [...snap.scores], lastMoveAt: [...snap.lastMoveAt] };
}
