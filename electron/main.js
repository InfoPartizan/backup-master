import {
  app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, Notification, powerSaveBlocker, nativeTheme, screen,
} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Engine, resolveRcloneBinary } from './engine.js';
import { Store, DEFAULT_JOB, LOCAL } from './store.js';
import { Remotes, fingerprintOf, remoteName, humanizeError } from './remotes.js';
import { Runner, scheduleToCron, nextRunsFor } from './runner.js';
import { probe as probeDb, listDumps } from './dbdump.js';
import { trayImage, appIcon } from './icons.js';
import { effectiveRate, isValidRate } from './bandwidth.js';
import { Stats } from './stats.js';
import { License } from './license.js';
import { SITE_URL } from './license-key.js';
import { checkForUpdate, currentOffer, installUpdate, scheduleUpdateChecks } from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(__dirname, '..');
const isDev = !app.isPackaged;
const DEV_URL = 'http://127.0.0.1:5181';

app.setName('Backup Master');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (isDev) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Backup Master Community'));
  if (process.env.BM_DEBUG_PORT) app.commandLine.appendSwitch('remote-debugging-port', process.env.BM_DEBUG_PORT);
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}

let win = null;
let tray = null;
let quitting = false;
let powerId = null;
let runnerBusy = false;

function syncSuspension() {
  const away = !!(win && !win.isDestroyed() && (!win.isVisible() || win.isMinimized()));
  const need = runnerBusy || away;
  if (need && powerId === null) powerId = powerSaveBlocker.start('prevent-app-suspension');
  if (!need && powerId !== null) {
    powerSaveBlocker.stop(powerId);
    powerId = null;
  }
}
let store;
let engine;
let remotes;
let runner;
let stats;
let license;

// ---------------------------------------------------------------- state push
function publicState() {
  return {
    platform: process.platform,
    version: app.getVersion(),
    engine: { state: engine.state, error: engine.lastError, version: engine.version },
    settings: store.settings,
    connections: store.listConnections(),
    jobs: store.publicJobs(),
    tapes: Object.fromEntries(store.jobs.map((j) => [j.id, store.historySummary(j.id, 40)])),
    runner: runner.snapshot(),
    license: license.public(),
    locked: store.locked,
    dataDir: app.getPath('userData'),
    defaultJob: DEFAULT_JOB,
  };
}

let pushTimer = null;
function pushState() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (win && !win.isDestroyed()) win.webContents.send('state', publicState());
    updateTray();
  }, 30);
}

// ---------------------------------------------------------------- window
function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1320, area.width - 40);
  const height = Math.min(860, area.height - 40);
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width,
    height,
    minWidth: 980,
    minHeight: 620,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#121211' : '#F2F0EB',
    icon: isMac ? undefined : appIcon(256),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  if (isMac) win.setWindowButtonVisibility(false);
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show();
  });
  win.on('maximize', () => win.webContents.send('window', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('window', { maximized: false }));
  win.on('show', syncSuspension);
  win.on('hide', syncSuspension);
  win.on('minimize', syncSuspension);
  win.on('restore', () => {
    paintWindow();
    syncSuspension();
  });
  win.on('close', (e) => {
    if (quitting || !store.settings.closeToTray) return;
    e.preventDefault();
    win.hide();
    if (process.platform === 'darwin') app.dock?.hide();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(DEV_URL) && !url.startsWith('file://')) e.preventDefault();
  });
  if (isDev) win.loadURL(DEV_URL);
  else win.loadFile(path.join(appRoot, 'dist', 'index.html'));
}

function paintWindow() {
  if (!win || win.isDestroyed() || !store) return;
  const theme = store.settings.theme || 'system';
  const dark = theme === 'dark' || (theme !== 'light' && nativeTheme.shouldUseDarkColors);
  win.setBackgroundColor(dark ? '#151514' : '#F2F0EB');
}

function showWindow() {
  if (process.platform === 'darwin') app.dock?.show();
  if (!win || win.isDestroyed()) createWindow();
  paintWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  syncSuspension();
}

// ---------------------------------------------------------------- tray
function updateTray() {
  if (!tray) return;
  const snap = runner.snapshot();
  const runningIds = Object.keys(snap.running).filter((id) => snap.running[id].kind === 'run');
  const names = runningIds.map((id) => store.getJob(id)?.name).filter(Boolean);
  tray.setToolTip(names.length ? `Backup Master — copying: ${names.join(', ')}` : 'Backup Master');
  const jobItems = store.jobs.slice(0, 12).map((j) => ({
    label: `${snap.running[j.id] ? '● ' : ''}${j.name || 'Untitled'}`,
    click: () => runner.enqueue(j.id, 'manual'),
    enabled: !snap.running[j.id],
  }));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Backup Master', click: showWindow },
      { type: 'separator' },
      { label: 'Run now', submenu: jobItems.length ? jobItems : [{ label: 'No jobs', enabled: false }] },
      {
        label: 'Run all',
        enabled: store.jobs.length > 0,
        click: () => store.jobs.forEach((j) => runner.enqueue(j.id, 'manual')),
      },
      {
        label: 'Stop all',
        enabled: runningIds.length > 0 || snap.queued.length > 0,
        click: () => runner.stopAll(),
      },
      { type: 'separator' },
      {
        label: 'Schedule paused',
        type: 'checkbox',
        checked: !!store.settings.paused,
        click: (item) => setSettings({ paused: item.checked }),
      },
      { type: 'separator' },
      { label: 'Quit', click: () => requestQuit() },
    ]),
  );
}

function createTray() {
  tray = new Tray(trayImage());
  tray.on('click', () => {
    if (process.platform !== 'darwin') showWindow();
  });
  updateTray();
}

// ---------------------------------------------------------------- settings / lifecycle
function applyLoginItem() {
  if (isDev) return;
  app.setLoginItemSettings({ openAtLogin: !!store.settings.openAtLogin, openAsHidden: true, args: ['--hidden'] });
}

let appliedRate = null;
async function applyBwLimit() {
  if (engine.state !== 'ready') return;
  const jobLimits = [...runner.active.entries()]
    .filter(([, a]) => a.kind === 'run')
    .map(([id]) => store.getJob(id)?.perf?.bwlimit)
    .filter(Boolean);
  const rate = effectiveRate(store.settings.bwlimit, jobLimits);
  if (rate === appliedRate) return;
  appliedRate = rate;
  try {
    await engine.rc('core/bwlimit', { rate });
  } catch (err) {
    appliedRate = null;
    engine.pushLog(JSON.stringify({ level: 'error', msg: `bwlimit ${rate}: ${err.message}` }));
  }
}

function assertDeletableDir(p) {
  if (!p || !String(p).trim()) throw new Error('No folder was chosen');
  const resolved = path.resolve(p);
  const named = ['home', 'desktop', 'documents', 'downloads'].map((k) => {
    try {
      return app.getPath(k);
    } catch {
      return '';
    }
  });
  const denied = [path.parse(resolved).root, ...named].filter(Boolean).map((d) => path.resolve(d));
  if (denied.includes(resolved) || resolved.split(path.sep).filter(Boolean).length < 2) {
    throw new Error('That folder is too broad to delete');
  }
  return resolved;
}

function splitRemote(p) {
  const s = String(p || '').trim().replace(/\/+$/, '');
  if (!s || s === '/' || s === '~' || s === '.' || s === '..') throw new Error('Refusing to delete the server root or home folder');
  const i = s.lastIndexOf('/');
  const name = s.slice(i + 1);
  if (!name || name === '.' || name === '..') throw new Error('Refusing to delete the server root or home folder');
  return { parent: i <= 0 ? (s.startsWith('/') ? '/' : '') : s.slice(0, i), name };
}

function diskSpace(p) {
  let dir = p;
  while (dir && !fs.existsSync(dir)) {
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  try {
    const s = fs.statfsSync(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

function setSettings(patch) {
  const prev = { ...store.settings };
  const next = store.saveSettings(patch);
  if (prev.paused !== next.paused) runner.reschedule();
  if (prev.openAtLogin !== next.openAtLogin) applyLoginItem();
  if (prev.bwlimit !== next.bwlimit) applyBwLimit();
  if (prev.maxParallel !== next.maxParallel) runner.pump();
  if (prev.theme !== next.theme) nativeTheme.themeSource = next.theme;
  pushState();
  return next;
}

async function requestQuit() {
  const busy = [...runner.active.values()].some((a) => a.kind === 'run');
  if (busy) {
    const { response } = await dialog.showMessageBox(win && win.isVisible() ? win : undefined, {
      type: 'warning',
      buttons: ['Stop and quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'A copy is in progress',
      detail: 'Quitting now stops the job. Files already copied stay. The rest continue on the next run.',
    });
    if (response !== 0) return;
  }
  quitting = true;
  app.quit();
}

function notifyFinished({ job, run }) {
  const mode = store.settings.notify;
  if (mode === 'off' || run.status === 'stopped') return;
  if (mode === 'errors' && run.status === 'ok') return;
  if (!Notification.isSupported()) return;
  const title = run.status === 'ok' ? `${job.name}: done` : run.status === 'warn' ? `${job.name}: finished with warnings` : `${job.name}: error`;
  const body = run.error || `Files copied: ${run.files}`;
  const n = new Notification({ title, body, silent: run.status === 'ok' });
  n.on('click', () => {
    showWindow();
    win?.webContents.send('focus-job', job.id);
  });
  n.show();
}

// ---------------------------------------------------------------- license
function needLicense() {
  if (!runner.licensed()) throw new Error('A backup cannot start yet.');
}

/** License calls keep the server's error code so the UI can offer the right next step. */
function handleLicense(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, ...(await fn(...args)) };
    } catch (err) {
      return { ok: false, error: err.message, code: err.code || '', offline: !!err.offline, license: license.public() };
    }
  });
}

async function onVault(has) {
  store.setVault(license.vaultKey());
  if (engine.state === 'ready') {
    if (has) await remotes.registerAll();
    else {
      await runner.stopAll();
      await remotes.unregisterAll();
    }
  }
  runner.reschedule();
  pushState();
}

// ---------------------------------------------------------------- IPC
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

function registerIpc() {
  handle('state:get', () => publicState());

  handle('settings:save', (patch) => {
    if ('bwlimit' in patch && !isValidRate(patch.bwlimit)) return { ok: false, error: 'Could not read the limit. Example: 5M, 1M:5M or 08:00,1M 23:00,off' };
    return setSettings(patch);
  });
  handle('fs:space', (p) => diskSpace(p));

  handle('conn:test', (draft) => (needLicense(), remotes.test(draft)));
  handle('conn:browse', async (args) => {
    needLicense();
    const res = await remotes.browse(args);
    if (args.connectionId) pushState();
    return res;
  });
  handle('conn:save', async (draft) => {
    needLicense();
    const saved = store.saveConnection(draft);
    store.patchConnection(saved.id, { homeDir: '', ...(draft.hostKeys ? { hostFingerprint: fingerprintOf(draft.hostKeys) } : {}) });
    await remotes.refresh(saved.id).catch(() => {});
    pushState();
    return { ok: true, connection: store.publicConnection(store.connections.find((c) => c.id === saved.id)) };
  });
  handle('conn:delete', (id) => {
    store.deleteConnection(id);
    engine.rc('config/delete', { name: `bm_${id}` }).catch(() => {});
    pushState();
    return { ok: true };
  });

  handle('job:save', (job) => {
    if (job.perf?.bwlimit && !isValidRate(job.perf.bwlimit)) return { ok: false, error: 'Could not read the speed limit. Example: 2M or 08:00,1M 23:00,off', field: 'bwlimit' };
    if (job.dbPass) needLicense();
    const saved = store.saveJob(job);
    applyBwLimit();
    runner.reschedule();
    pushState();
    return { ok: true, job: store.publicJob(saved) };
  });
  handle('db:test', async ({ connectionId, jobId, db, pass }) => {
    needLicense();
    const conn = store.getConnection(connectionId);
    if (!conn) return { ok: false, error: 'Connection not found' };
    if (conn.type !== 'sftp') return { ok: false, error: 'Databases are copied only over SSH (an SFTP connection)' };
    const res = await probeDb({
      conn,
      secret: conn.secret,
      db,
      pass: pass !== undefined ? pass : jobId ? store.dbPassword(jobId) : '',
      onHostKey: (keys) => store.patchConnection(conn.id, { hostKeys: keys, hostFingerprint: fingerprintOf(keys) }),
    });
    pushState();
    return res;
  });
  handle('job:dumps', (id) => {
    const job = store.getJob(id);
    return job?.kind === 'db' ? listDumps(job.localPath) : [];
  });
  handle('job:delete', async (arg) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const job = store.getJob(id);
    if (!job) return { ok: false, error: 'Job not found' };
    await runner.stop(id);
    const deadline = Date.now() + 8000;
    while (runner.active.has(id) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    if (runner.active.has(id)) return { ok: false, error: 'The job is still running. Stop it and try again.' };
    if (arg?.remote && job.connectionId === LOCAL) {
      try {
        fs.rmSync(assertDeletableDir(job.remotePath), { recursive: true });
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    } else if (arg?.remote) {
      const paths = Array.isArray(job.remotePaths) && job.remotePaths.length > 1 ? job.remotePaths : [job.remotePath];
      for (const remotePath of paths) {
        const { parent, name } = splitRemote(remotePath);
        try {
          await engine.rc('operations/purge', { fs: `${remoteName(job.connectionId)}:${parent}`, remote: name }, { timeout: 180000 });
        } catch (err) {
          throw new Error(humanizeError(err.message));
        }
      }
    }
    if (arg?.local) {
      try {
        fs.rmSync(assertDeletableDir(job.localPath), { recursive: true });
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    store.deleteJob(id);
    runner.reschedule();
    pushState();
    return { ok: true };
  });
  handle('job:reorder', (ids) => {
    store.reorderJobs(ids);
    pushState();
    return { ok: true };
  });
  handle('job:run', (id) => runner.enqueue(id, 'manual'));
  handle('job:stop', (id) => runner.stop(id).then(() => ({ ok: true })));
  handle('job:check', (id) => runner.check(id));
  handle('job:history', (id) => store.history(id));
  handle('stats:get', (opts) => stats.get(opts || {}));
  handle('job:versions', (id) => {
    const job = store.getJob(id);
    return job ? runner.versionsList(job) : [];
  });

  handle('schedule:preview', (schedule) => {
    const expr = scheduleToCron(schedule);
    if (!expr) return { expr: '', runs: [] };
    const runs = nextRunsFor(expr, 3);
    return Array.isArray(runs) ? { expr, runs } : { expr, error: runs.error };
  });

  handle('engine:logs', () => engine.logs.slice(-800));

  handle('dialog:folder', async (opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: opts.title || 'Choose a folder',
      defaultPath: opts.defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('dialog:file', async (opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: opts.title || 'Choose a file',
      defaultPath: opts.defaultPath || path.join(app.getPath('home'), '.ssh'),
      properties: ['openFile', 'showHiddenFiles'],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('fs:readKey', (file) => {
    const st = fs.statSync(file);
    if (st.size > 64 * 1024) throw new Error('That file is too large for a key');
    return fs.readFileSync(file, 'utf8');
  });
  handle('shell:open', (p) => {
    if (typeof p !== 'string' || !p) return false;
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
    shell.openPath(p);
    return true;
  });
  handle('shell:reveal', (p) => {
    if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p);
    return true;
  });
  handle('shell:external', (url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
    return true;
  });

  handleLicense('license:code', (email) => license.requestCode(email));
  handleLicense('license:verify', ({ email, code, consent }) => license.verify(email, code, consent));
  handle('update:get', () => currentOffer());
  handle('update:check', async () => {
    const found = await checkForUpdate();
    if (found && win && !win.isDestroyed()) win.webContents.send('update', found);
    return found;
  });
  handle('update:install', () => installUpdate(win));
  handleLicense('license:activate', async () => (await license.activate(), {}));
  handleLicense('license:sync', async () => {
    await license.sync();
    await license.refreshAccount();
    return {};
  });
  handleLicense('license:unbind', (id) => license.unbind(id));
  handleLicense('license:release', () => license.release());
  handleLicense('license:logout', () => license.logout());
  handleLicense('license:plans', () => license.plans());
  handleLicense('license:pay', async ({ planId, months }) => {
    const r = await license.pay(planId, months);
    if (typeof r.url === 'string' && /^https:\/\//.test(r.url)) shell.openExternal(r.url);
    return { url: r.url, number: r.number };
  });
  handleLicense('license:payStatus', (number) => license.payStatus(number));
  handle('license:site', (p = '') => {
    const url = new URL(String(p), SITE_URL);
    if (url.origin === new URL(SITE_URL).origin) shell.openExternal(url.toString());
    return true;
  });

  ipcMain.on('win:min', () => win?.minimize());
  ipcMain.on('win:max', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
  ipcMain.on('win:close', () => win?.close());
  ipcMain.on('app:quit', () => requestQuit());
}

// ---------------------------------------------------------------- boot
app.on('second-instance', () => showWindow());
app.on('activate', () => showWindow());
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  requestQuit();
});
let engineStopped = false;
app.on('will-quit', (e) => {
  if (engineStopped || !engine) return;
  e.preventDefault();
  Promise.race([
    (async () => {
      await runner.stopAll();
      await engine.stop();
    })(),
    new Promise((r) => setTimeout(r, 4000)),
  ]).finally(() => {
    engineStopped = true;
    app.exit(0);
  });
});
app.on('window-all-closed', () => {
  /* stays alive in tray */
});

app.whenReady().then(async () => {
  const dataDir = app.getPath('userData');
  store = new Store(dataDir);
  nativeTheme.themeSource = store.settings.theme;
  engine = new Engine({
    binPath: resolveRcloneBinary({ isPackaged: app.isPackaged, appRoot, resourcesPath: process.resourcesPath }),
    cacheDir: path.join(dataDir, 'rclone-cache'),
  });
  remotes = new Remotes(engine, store);
  license = new License({ dir: dataDir, version: app.getVersion() });
  store.setVault(license.vaultKey());
  runner = new Runner({ engine, store, remotes, license });
  runner.watchLinks();
  stats = new Stats({ store, engine, runner });

  let firstReady = true;
  engine.on('state', pushState);
  engine.on('ready', async () => {
    appliedRate = null;
    if (!store.locked) await remotes.registerAll();
    for (const c of store.locked ? [] : store.connections) {
      if (c.type === 'sftp' && !c.homeDir) remotes.homeDir(c.id).then((home) => home && pushState()).catch(() => {});
    }
    await applyBwLimit();
    if (firstReady) {
      firstReady = false;
      runner.reschedule();
      runner.startupRuns();
    }
    pushState();
  });
  runner.on('changed', () => {
    pushState();
    applyBwLimit();
  });
  setInterval(applyBwLimit, 30000);
  runner.on('progress', (p) => win && !win.isDestroyed() && win.webContents.send('progress', p));
  runner.on('finished', notifyFinished);
  runner.on('busy', (busy) => {
    runnerBusy = !!busy;
    syncSuspension();
  });

  license.on('changed', pushState);
  license.on('vault', (has) => onVault(has).catch((err) => engine.pushLog(JSON.stringify({ level: 'error', msg: `vault: ${err.message}` }))));

  registerIpc();
  if (process.platform === 'darwin' && isDev) app.dock?.setIcon(appIcon(512));
  createWindow();
  createTray();
  applyLoginItem();
  engine.start().catch((err) => engine.setState('error', err.message));
  license.start();
  scheduleUpdateChecks(() => win);
});
