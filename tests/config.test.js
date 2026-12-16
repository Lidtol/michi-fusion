import { describe, it, expect } from 'vitest';
import config from '../vitest.config.js';

// Protege la configuración de cobertura: si alguien baja el umbral o saca
// una carpeta de la medición, este test falla en local y en GitHub Actions.
describe('configuración de cobertura', () => {
  const { coverage } = config.test;

  it('usa el proveedor v8', () => {
    expect(coverage.provider).toBe('v8');
  });

  it('mide la lógica del juego y la comunicación con el servidor', () => {
    expect(coverage.include).toEqual(['src/game/**/*.js', 'src/net/**/*.js']);
  });

  it('exige el 100 % en todas las métricas', () => {
    expect(coverage.thresholds).toEqual({
      lines: 100,
      functions: 100,
      branches: 100,
      statements: 100,
    });
  });
});
