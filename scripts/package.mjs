import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const releasesDir = path.join(rootDir, 'releases');

async function packDirectory(sourceDir, outFile) {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Build directory missing: ${sourceDir}. Run "pnpm build" first.`);
  }
  const zip = new JSZip();

  function addFiles(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        addFiles(fullPath, relPath);
      } else {
        zip.file(relPath, fs.readFileSync(fullPath));
      }
    }
  }

  addFiles(sourceDir);
  const content = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
  fs.writeFileSync(outFile, content);
  console.log(`Packaged ${path.relative(rootDir, outFile)} (${content.byteLength} bytes)`);
}

async function run() {
  fs.mkdirSync(releasesDir, { recursive: true });
  await packDirectory(
    path.join(rootDir, 'dist/chromium'),
    path.join(releasesDir, `prune-chromium-v${version}.zip`),
  );
  await packDirectory(
    path.join(rootDir, 'dist/firefox'),
    path.join(releasesDir, `prune-firefox-v${version}.xpi`),
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
