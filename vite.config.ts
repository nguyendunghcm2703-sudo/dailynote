import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // A unique service-worker URL ensures installed PWAs detect every new build,
  // even when public/sw.js itself has not changed.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString()) }
});
