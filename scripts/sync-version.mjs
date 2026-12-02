import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = process.argv[2] ?? pkg.version;

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid semver version: ${version}`);
  process.exit(1);
}

// Chrome/Firefox extension manifest versions only allow up to 4 dot-separated integers.
const manifestVersion = version.split('-')[0];

pkg.version = version;
fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

const baseManifestPath = path.join(root, 'manifests/manifest.base.json');
const baseManifest = JSON.parse(fs.readFileSync(baseManifestPath, 'utf8'));
baseManifest.version = manifestVersion;
fs.writeFileSync(baseManifestPath, JSON.stringify(baseManifest, null, 2) + '\n');

console.log(`Synchronized version to ${version} (manifest version: ${manifestVersion})`);
