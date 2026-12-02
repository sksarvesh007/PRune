import fs from 'node:fs';
import path from 'node:path';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import { generateIcons } from './generate-icons.mjs';

const rootDir = process.cwd();
const args = new Set(process.argv.slice(2));
const watchMode = args.has('--watch');
const testMode = args.has('--test-mode');

function resolveTargets() {
  if (args.has('--all')) return ['chromium', 'firefox'];
  const targetArg = [...args].find((a) => a.startsWith('--target='));
  if (targetArg) {
    const t = targetArg.split('=')[1];
    if (t === 'chromium' || t === 'firefox') return [t];
    throw new Error(`Unsupported target: ${t}`);
  }
  return ['chromium', 'firefox'];
}

function writeManifest(target, outDir) {
  const base = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifests/manifest.base.json'), 'utf8'));
  const specific = JSON.parse(fs.readFileSync(path.join(rootDir, `manifests/manifest.${target}.json`), 'utf8'));

  const merged = {
    ...base,
    ...specific,
  };

  if (testMode) {
    merged.host_permissions = [
      ...(merged.host_permissions ?? []),
      'http://127.0.0.1/*',
      'http://localhost/*',
    ];
    merged.content_scripts = (merged.content_scripts ?? []).map((cs) => ({
      ...cs,
      matches: [...cs.matches, 'http://127.0.0.1/*', 'http://localhost/*'],
    }));
  }

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(merged, null, 2) + '\n');
}

async function buildTarget(target) {
  const outDirName = testMode ? `${target}-test` : target;
  const outDir = path.join(rootDir, 'dist', outDirName);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const define = {
    __PRUNE_TARGET__: JSON.stringify(target),
    __PRUNE_TEST_MODE__: JSON.stringify(testMode),
  };

  // 1. Build UI (popup.html & options.html)
  await viteBuild({
    configFile: false,
    root: path.join(rootDir, 'src/ui'),
    base: './',
    plugins: [react()],
    define,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: testMode ? 'inline' : false,
      minify: !testMode,
      rollupOptions: {
        input: {
          popup: path.join(rootDir, 'src/ui/popup.html'),
          options: path.join(rootDir, 'src/ui/options.html'),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
        },
      },
    },
    logLevel: 'warn',
  });

  // 2. Build background script (single self-contained ES module)
  await viteBuild({
    configFile: false,
    root: rootDir,
    define,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: testMode ? 'inline' : false,
      minify: !testMode,
      lib: {
        entry: path.join(rootDir, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'warn',
  });

  // 3. Build content script (single self-contained IIFE)
  await viteBuild({
    configFile: false,
    root: rootDir,
    define,
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: testMode ? 'inline' : false,
      minify: !testMode,
      lib: {
        entry: path.join(rootDir, 'src/content/index.ts'),
        name: 'PRuneContentScript',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'warn',
  });

  // 4. Generate extension icons and write manifest
  generateIcons(path.join(outDir, 'icons'));
  writeManifest(target, outDir);

  console.log(`Built PRune (${target}${testMode ? ' test' : ''}) -> dist/${outDirName}`);
}

async function run() {
  const targets = resolveTargets();
  for (const target of targets) {
    await buildTarget(target);
  }

  if (watchMode) {
    console.log('Watching src/ and manifests/ for changes...');
    let timer = null;
    const triggerRebuild = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          for (const target of targets) {
            await buildTarget(target);
          }
        } catch (err) {
          console.error('Rebuild failed:', err);
        }
      }, 200);
    };

    fs.watch(path.join(rootDir, 'src'), { recursive: true }, triggerRebuild);
    fs.watch(path.join(rootDir, 'manifests'), { recursive: true }, triggerRebuild);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
