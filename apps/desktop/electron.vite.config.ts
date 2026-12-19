import { join } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: {
      lib: { entry: 'src/main/index.ts' },
      // Core is TypeScript source and is bundled with its pure JavaScript dependencies. Only the
      // native module stays outside the bundle (and `electron`, which the runtime provides).
      externalizeDeps: { exclude: ['@jade/core'] },
    },
  },
  preload: {
    build: {
      lib: { entry: 'src/preload/index.ts' },
      // A sandboxed preload script cannot load other files: one CommonJS file, nothing external.
      externalizeDeps: false,
      rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'src/renderer',
    build: {
      rolldownOptions: { input: join(import.meta.dirname, 'src/renderer/index.html') },
    },
    plugins: [react()],
    // The mobile app pins another React, so node_modules can hold more than one copy; the
    // window must load exactly one, or hooks break.
    resolve: { dedupe: ['react', 'react-dom'] },
  },
});
