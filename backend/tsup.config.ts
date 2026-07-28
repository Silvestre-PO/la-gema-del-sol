import { defineConfig } from 'tsup';

// Un bundle por Lambda. El AWS SDK se empaqueta en el bundle (no se marca como
// external) para no depender de la version que trae el runtime de Lambda.
export default defineConfig({
  entry: [
    'functions/init-session.ts',
    'functions/handle-message.ts',
    'functions/get-state.ts',
  ],
  outDir: 'dist',
  format: ['esm'],
  outExtension: () => ({ js: '.mjs' }),
  target: 'node20',
  platform: 'node',
  bundle: true,
  splitting: false,
  sourcemap: true,
  minify: false,
  treeshake: true,
  clean: true,
});
