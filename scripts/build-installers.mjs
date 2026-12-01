/**
 * Local 1.0.0 installers. Each electron-builder call uses its own output folder,
 * otherwise the next target deletes the previous installer.
 * Does not publish anything.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}

run('node', ['scripts/fetch-rclone.mjs', '--all']);
run('npm', ['run', 'build']);
run('npx', ['electron-builder', '--mac', '--universal', '-c.directories.output=artifact/mac']);
run('node', ['scripts/pack-mac.mjs']);
run('npx', ['electron-builder', '--win', '--x64', '-c.directories.output=artifact/win']);
run('npx', ['electron-builder', '--linux', '--x64', '--arm64', '-c.directories.output=artifact/linux']);
