import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Stamp the built sw.js with this build's id and asset list. Its bytes then differ
// on every release, which is how an already-open app detects a new version.
function stampServiceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const file = resolve(outDir, 'sw.js');
      const assets = readdirSync(resolve(outDir, 'assets')).map(name => `/assets/${name}`);
      writeFileSync(file, readFileSync(file, 'utf8')
        .replace('__BUILD_ID__', Date.now().toString())
        .replace('self.__ASSETS__ || []', JSON.stringify(assets)));
    }
  };
}

export default defineConfig({
  plugins: [react(), stampServiceWorker()]
});
