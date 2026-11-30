import { build } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'dist');

const sharedResolve = {
  alias: {
    '@shared': resolve(rootDir, 'src/shared'),
  },
};

async function runBuild() {
  // 1. HTML extension pages + public static assets (manifest.json, icons)
  await build({
    root: rootDir,
    publicDir: resolve(rootDir, 'public'),
    resolve: sharedResolve,
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: resolve(rootDir, 'popup.html'),
          options: resolve(rootDir, 'options.html'),
          offscreen: resolve(rootDir, 'offscreen.html'),
          permissions: resolve(rootDir, 'permissions.html'),
          sidepanel: resolve(rootDir, 'sidepanel.html'),
        },
      },
    },
  });

  // 2. Content script (self-contained IIFE – required for MV3 classic content scripts)
  await build({
    root: rootDir,
    publicDir: false,
    resolve: sharedResolve,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, 'src/content/index.ts'),
        name: 'GeminiVoiceDictationContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 3. Background service worker (self-contained ES module)
  await build({
    root: rootDir,
    publicDir: false,
    resolve: sharedResolve,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, 'src/background/service-worker.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 4. AudioWorklet processor (self-contained ES module for AudioWorklet.addModule)
  await build({
    root: rootDir,
    publicDir: false,
    resolve: sharedResolve,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, 'src/offscreen/pcm-worklet.ts'),
        formats: ['es'],
        fileName: () => 'pcm-worklet.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
}

runBuild().catch((err) => {
  console.error('Extension build failed:', err);
  process.exit(1);
});
