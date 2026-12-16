import { describe, it, expect } from 'vitest';
import {
  cell, expOf, ownerOf, valueOf, isEmpty, isPlayer,
  EMPTY, NEUTRAL, PLAYER_A, PLAYER_B, MAX_EXP, WIN_EXP,
} from '../src/game/cell.js';

describe('cell', () => {
  it('guarda el dueño en los bits 4-5 y el exponente en los bits 0-3', () => {
    expect(cell(PLAYER_A, 1)).toBe(0b0001_0001);
    expect(cell(PLAYER_B, 3)).toBe(0b0010_0011);
    expect(cell(NEUTRAL, 2)).toBe(0b0000_0010);
  });

  it('lee el exponente, el dueño y el valor de un byte', () => {
    const b = cell(PLAYER_B, 5);
    expect(expOf(b)).toBe(5);
    expect(ownerOf(b)).toBe(PLAYER_B);
    expect(valueOf(b)).toBe(32);
  });

  it('una celda vacía vale 0', () => {
    expect(valueOf(EMPTY)).toBe(0);
    expect(isEmpty(EMPTY)).toBe(true);
    expect(isEmpty(cell(NEUTRAL, 1))).toBe(false);
  });

  it('el exponente máximo cabe en 4 bits y el de victoria es 1024', () => {
    expect(valueOf(cell(PLAYER_A, MAX_EXP))).toBe(2048);
    expect(valueOf(cell(PLAYER_A, WIN_EXP))).toBe(1024);
    expect(ownerOf(cell(PLAYER_B, MAX_EXP))).toBe(PLAYER_B);
  });

  it('solo 1 y 2 son jugadores', () => {
    expect(isPlayer(PLAYER_A)).toBe(true);
    expect(isPlayer(PLAYER_B)).toBe(true);
    expect(isPlayer(NEUTRAL)).toBe(false);
    expect(isPlayer(3)).toBe(false);
  });
});
