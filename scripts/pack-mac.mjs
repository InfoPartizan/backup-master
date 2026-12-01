/**
 * Mac .pkg from the electron-builder mac-universal .app.
 * Do not edit Info.plist or codesign — that breaks the app on macOS 26.
 *
 * preinstall quits the previous copy, postinstall opens the app after Installer exits.
 * BundleIsRelocatable=false, install location /Applications.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const VER = pkgJson.version;
const APP_ID = 'ru.backupmaster.app';
const PRODUCT = 'Backup Master';
const APP_NAME = `${PRODUCT}.app`;
const OUT_NAME = `BackupMaster-${VER}-mac-universal.pkg`;

const ARTIFACT = path.join(ROOT, 'artifact');
const APP_CANDIDATES = [
  path.join(ARTIFACT, 'mac', 'mac-universal', APP_NAME),
  path.join(ARTIFACT, 'mac-universal', APP_NAME),
  path.join(ARTIFACT, 'mac', 'mac', APP_NAME),
  path.join(ARTIFACT, 'mac', APP_NAME),
];

function die(msg) {
  console.error(`[pack-mac] ERROR: ${msg}`);
  process.exit(1);
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0) die(`${cmd} ${args.join(' ')} failed (exit ${r.status})`);
}

const appSrc = APP_CANDIDATES.find((p) => fs.existsSync(p));
if (!appSrc) die(`missing app bundle for "${APP_NAME}". Looked:\n  ${APP_CANDIDATES.join('\n  ')}`);

console.log(`[pack-mac] app: ${appSrc}`);
console.log(`[pack-mac] → ${OUT_NAME}`);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-pkg-'));
const rootDir = path.join(work, 'root');
const scriptsDir = path.join(work, 'scripts');
const componentPkg = path.join(work, 'component.pkg');
const componentsPlist = path.join(work, 'components.plist');
const distributionXml = path.join(work, 'distribution.xml');

fs.mkdirSync(rootDir);
fs.mkdirSync(scriptsDir);

const stagedApp = path.join(rootDir, APP_NAME);
run('ditto', [appSrc, stagedApp]);

function fixAbsSymlinks(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) {
      const target = fs.readlinkSync(full);
      if (path.isAbsolute(target)) {
        const rel = path.relative(path.dirname(full), target);
        fs.unlinkSync(full);
        fs.symlinkSync(rel, full);
      }
    } else if (ent.isDirectory()) {
      fixAbsSymlinks(full);
    }
  }
}
fixAbsSymlinks(stagedApp);

run('chmod', ['-R', 'a+rX', stagedApp]);

const preinstall = `#!/bin/bash
osascript -e 'quit app "${PRODUCT}"' 2>/dev/null || true
killall "${PRODUCT}" 2>/dev/null || true
sleep 1
rm -rf "/Applications/${APP_NAME}" 2>/dev/null || true
exit 0
`;
fs.writeFileSync(path.join(scriptsDir, 'preinstall'), preinstall);
fs.chmodSync(path.join(scriptsDir, 'preinstall'), 0o755);

const postinstall = `#!/bin/bash
set -e
APP="/Applications/${APP_NAME}"
CONSOLE_USER=$(stat -f '%Su' /dev/console 2>/dev/null || echo "")

if [ -d "$APP" ]; then
  chmod -R a+rX "$APP" 2>/dev/null || true
  if [ -n "$CONSOLE_USER" ] && [ "$CONSOLE_USER" != "root" ]; then
    chown -R "$CONSOLE_USER":staff "$APP" 2>/dev/null || true
  fi
fi

xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

if [ -n "$CONSOLE_USER" ] && [ "$CONSOLE_USER" != "root" ] && [ -d "$APP" ]; then
  sudo -u "$CONSOLE_USER" /usr/bin/touch "$APP" 2>/dev/null || true
  LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  if [ -x "$LSREG" ]; then
    sudo -u "$CONSOLE_USER" "$LSREG" -f "$APP" 2>/dev/null || true
  fi
fi

(
  i=0
  while [ "$i" -lt 90 ]; do
    sleep 1
    i=$((i + 1))
    if pgrep -x Installer >/dev/null 2>&1; then
      continue
    fi
    if [ -n "$CONSOLE_USER" ] && [ "$CONSOLE_USER" != "root" ] && [ -d "$APP" ]; then
      sudo -u "$CONSOLE_USER" open "$APP" 2>/dev/null || open "$APP" 2>/dev/null || true
    else
      open "$APP" 2>/dev/null || true
    fi
    exit 0
  done
) >/dev/null 2>&1 &
exit 0
`;
fs.writeFileSync(path.join(scriptsDir, 'postinstall'), postinstall);
fs.chmodSync(path.join(scriptsDir, 'postinstall'), 0o755);

fs.writeFileSync(
  componentsPlist,
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
  <dict>
    <key>BundleHasStrictIdentifier</key>
    <true/>
    <key>BundleIsRelocatable</key>
    <false/>
    <key>BundleIsVersionChecked</key>
    <false/>
    <key>BundleOverwriteAction</key>
    <string>upgrade</string>
    <key>RootRelativeBundlePath</key>
    <string>${APP_NAME}</string>
  </dict>
</array>
</plist>
`,
);

fs.writeFileSync(
  distributionXml,
  `<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>${PRODUCT}</title>
  <organization>${APP_ID}</organization>
  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
  <options customize="never" require-scripts="false" hostArchitectures="x86_64,arm64"/>
  <choices-outline>
    <line choice="default"/>
  </choices-outline>
  <choice id="default" title="${PRODUCT}">
    <pkg-ref id="${APP_ID}"/>
  </choice>
  <pkg-ref id="${APP_ID}" version="${VER}" onConclusion="none">component.pkg</pkg-ref>
</installer-gui-script>
`,
);

console.log('[pack-mac] pkgbuild…');
run('pkgbuild', ['--root', rootDir, '--component-plist', componentsPlist, '--scripts', scriptsDir, '--identifier', APP_ID, '--version', VER, '--install-location', '/Applications', componentPkg]);

fs.mkdirSync(ARTIFACT, { recursive: true });
const outPath = path.join(ARTIFACT, OUT_NAME);
console.log('[pack-mac] productbuild…');
run('productbuild', ['--distribution', distributionXml, '--package-path', work, outPath]);
console.log(`[pack-mac] ready: ${outPath} (${(fs.statSync(outPath).size / (1024 * 1024)).toFixed(1)} MB)`);
fs.rmSync(work, { recursive: true, force: true });
