import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const sharedPath = fileURLToPath(new URL('./shared', import.meta.url));

export default defineConfig({
  // El alias @shared resuelve igual que en los builds de app (frontend/vite.config.ts
  // y las paths de tsconfig.base.json), asi los tests importan los mismos fuentes.
  resolve: {
    alias: {
      '@shared': sharedPath,
    },
  },
  test: {
    environment: 'node',
    include: ['{shared,backend,frontend}/**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '.tsbuild/**'],
    // Fija el minimo global de 100 iteraciones por propiedad (Requisito 13.5).
    setupFiles: ['./shared/test/setup-fast-check.ts'],
    passWithNoTests: true,
  },
});
