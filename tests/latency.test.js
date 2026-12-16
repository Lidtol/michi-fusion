import { describe, it, expect } from 'vitest';
import { createLatency, MAX_DELAY_MS, SAMPLES } from '../src/net/latency.js';

describe('createLatency', () => {
  it('sin medidas, el retraso es 0', () => {
    expect(createLatency().delay()).toBe(0);
  });

  it('el retraso es la mitad de la ida y vuelta, redondeado', () => {
    const l = createLatency();
    l.add(201);
    expect(l.delay()).toBe(101);
  });

  it('usa la mediana: un pico suelto no cambia el retraso', () => {
    const l = createLatency();
    [100, 120, 900].forEach((rtt) => l.add(rtt));
    expect(l.delay()).toBe(60);
  });

  it('solo cuenta las últimas medidas', () => {
    const l = createLatency({ samples: 3 });
    [400, 400, 400, 100, 100, 100].forEach((rtt) => l.add(rtt));
    expect(l.delay()).toBe(50);
    expect(SAMPLES).toBe(5);
  });

  it('tiene un tope', () => {
    const l = createLatency();
    l.add(5_000);
    expect(l.delay()).toBe(MAX_DELAY_MS);
    const custom = createLatency({ maxDelay: 30 });
    custom.add(200);
    expect(custom.delay()).toBe(30);
  });

  it('ignora valores imposibles', () => {
    const l = createLatency();
    [-5, NaN, Infinity].forEach((rtt) => l.add(rtt));
    expect(l.delay()).toBe(0);
  });
});
