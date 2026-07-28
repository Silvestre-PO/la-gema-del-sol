import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

// Unico valor de configuracion que viaja al cliente: VITE_API_BASE_URL.
// Nunca se inyectan credenciales ni identificadores secretos en el bundle
// (Requisito 22.11).
export default defineConfig({
  base: './',
  publicDir: 'public',
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false,
    emptyOutDir: true,
  },
  server: {
    port: 5173,
  },
});
