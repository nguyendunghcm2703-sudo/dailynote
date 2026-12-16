import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import JavaScriptObfuscator from 'javascript-obfuscator';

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

// Obfuscate only Vite's fingerprinted application bundles. Keep sw.js readable
// and untouched: it is the update controller and is stamped by the plugin above.
function obfuscateProductionAssets(): Plugin {
  let outDir = '';
  return {
    name: 'obfuscate-production-assets',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const assetsDir = resolve(outDir, 'assets');
      for (const name of readdirSync(assetsDir)) {
        if (!name.endsWith('.js')) continue;
        const file = resolve(assetsDir, name);
        const source = readFileSync(file, 'utf8');
        const result = JavaScriptObfuscator.obfuscate(source, {
          compact: true,
          sourceMap: false,
          controlFlowFlattening: false,
          deadCodeInjection: false,
          debugProtection: false,
          disableConsoleOutput: false,
          identifierNamesGenerator: 'hexadecimal',
          renameGlobals: false,
          selfDefending: false,
          simplify: true,
          splitStrings: false,
          stringArray: true,
          stringArrayRotate: true,
          stringArrayShuffle: true,
          stringArrayThreshold: 0.65,
          transformObjectKeys: false
        });
        writeFileSync(file, result.getObfuscatedCode());
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), stampServiceWorker(), obfuscateProductionAssets()],
  build: {
    sourcemap: false
  }
});
