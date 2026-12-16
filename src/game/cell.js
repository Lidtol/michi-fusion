// Una celda del tablero cabe en un byte:
//   bits 0-3: exponente del valor (0 = vacía, 1 = 2, 2 = 4 … 11 = 2048)
//   bits 4-5: dueño (0 = neutral, 1 = jugador A, 2 = jugador B)
//   bits 6-7: libres
// Guardar el exponente en vez del valor hace que fusionar sea sumar 1.

export const EMPTY = 0;

export const NEUTRAL = 0;
export const PLAYER_A = 1;
export const PLAYER_B = 2;

/** Exponente máximo que cabe en 4 bits y que el juego permite (2048). */
export const MAX_EXP = 11;

/** Exponente que da la victoria inmediata (1024). */
export const WIN_EXP = 10;

export const cell = (owner, exp) => (owner << 4) | exp;
export const expOf = (b) => b & 0x0f;
export const ownerOf = (b) => (b >> 4) & 0x03;
export const valueOf = (b) => (expOf(b) ? 1 << expOf(b) : 0);
export const isEmpty = (b) => expOf(b) === 0;
export const isPlayer = (p) => p === PLAYER_A || p === PLAYER_B;
