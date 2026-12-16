import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      // Solo se mide la lógica del juego y la comunicación con el servidor.
      // La interfaz (src/ui, src/main.js) queda fuera, como permite el enunciado.
      include: ['src/game/**/*.js', 'src/net/**/*.js'],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
