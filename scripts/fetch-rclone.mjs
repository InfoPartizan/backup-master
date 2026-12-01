// Downloads pinned rclone binaries into vendor/rclone/<platform>-<arch>/.
// Usage: node scripts/fetch-rclone.mjs            (current machine only)
//        node scripts/fetch-rclone.mjs --all      (mac, windows and linux)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const VERSION = 'v1.75.2';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = {
  'darwin-arm64': { asset: 'osx-arm64', exe: 'rclone' },
  'darwin-x64': { asset: 'osx-amd64', exe: 'rclone' },
  'win32-x64': { asset: 'windows-amd64', exe: 'rclone.exe' },
  'linux-x64': { asset: 'linux-amd64', exe: 'rclone' },
  'linux-arm64': { asset: 'linux-arm64', exe: 'rclone' },
};

const wanted = process.argv.includes('--all')
  ? Object.keys(TARGETS)
  : [`${process.platform}-${process.arch}`];

for (const key of wanted) {
  const t = TARGETS[key];
  if (!t) {
    console.error(`No rclone build mapped for ${key}`);
    process.exit(1);
  }
  const outDir = path.join(root, 'vendor', 'rclone', key);
  const outFile = path.join(outDir, t.exe);
  if (fs.existsSync(outFile)) {
    console.log(`${key}: already present`);
    continue;
  }
  const name = `rclone-${VERSION}-${t.asset}`;
  const url = `https://downloads.rclone.org/${VERSION}/${name}.zip`;
  console.log(`${key}: ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rclone-'));
  const zip = path.join(tmp, `${name}.zip`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  if (process.platform === 'win32') {
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force '${zip}' '${tmp}'`]);
  } else {
    execFileSync('unzip', ['-q', '-o', zip, '-d', tmp]);
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(path.join(tmp, name, t.exe), outFile);
  fs.chmodSync(outFile, 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${key}: ok`);
}
