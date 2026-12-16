import { defineConfig } from 'vite';

export default defineConfig({
  // Solo se exponen al cliente las variables que empiezan por VITE_.
  envPrefix: 'VITE_',
  build: {
    target: 'es2022',
  },
});
