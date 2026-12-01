import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const HISTORY_LIMIT = 1500;
// Per-file lists are only needed for recent runs; older ones keep just the totals.
const HISTORY_ITEMS_KEEP = 40;
const LEDGER_DAYS = 400;

const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const DEFAULT_SETTINGS = {
  theme: 'system',
  closeToTray: true,
  openAtLogin: false,
  notify: 'errors',
  maxParallel: 2,
  bwlimit: '',
  paused: false,
  lastDir: '',
};

/** connectionId of a job whose other side is a folder on this computer; remotePath is then absolute. */
export const LOCAL = 'local';

export const DEFAULT_JOB = {
  kind: 'files',
  name: '',
  group: '',
  connectionId: '',
  remotePath: '',
  localPath: '',
  direction: 'download',
  mirror: false,
  schedule: { kind: 'manual', time: '03:00', days: [1, 2, 3, 4, 5, 6, 0], every: 60, cron: '', debounce: 20 },
  runOnStart: false,
  catchUp: true,
  filters: { exclude: [], include: [], minSize: '', maxSize: '', maxAge: '', minAge: '', excludeIfPresent: '', skipHidden: false },
  versions: { enabled: true, keepDays: 0 },
  compare: 'modtime',
  skipNewerOnDest: false,
  ignoreExisting: false,
  perf: { transfers: 4, checkers: 8, multiThread: 4, bwlimit: '', retries: 3, lowLevelRetries: 10, timeout: '5m' },
  safety: { maxDelete: 0, maxTransfer: '' },
  bisync: { conflict: 'newer', needsResync: true },
  // kind === 'db': connectionId is an SFTP/SSH connection, localPath holds <db>/<db>_<stamp>.sql.gz
  db: { engine: 'mysql', host: '', port: '', user: '', osUser: '', maintDb: '', databases: [], exclude: [] },
  keep: { hours: 24, days: 30, weeks: 12 },
};

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = base && typeof base[k] === 'object' && !Array.isArray(base[k]) && base[k] !== null ? deepMerge(base[k], v) : v;
  }
  return out;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/**
 * Server passwords are encrypted with the per-device vault key that only arrives inside
 * a valid license lease (AES-256-GCM, `v`).
 */
function seal(secret, vault) {
  if (!vault) throw new Error('Could not open the local password store');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vault, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(secret || {}), 'utf8'), cipher.final()]);
  return { v: Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64') };
}

function unseal(sealed, vault) {
  if (!sealed) return {};
  try {
    if (sealed.v) {
      if (!vault) return {};
      const buf = Buffer.from(sealed.v, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', vault, buf.subarray(0, 12));
      decipher.setAuthTag(buf.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8'));
    }
  } catch {
    /* key changed or file damaged — user has to re-enter the password */
  }
  return {};
}

const secretFlags = (s) => ({ hasPassword: !!s.pass, hasKey: !!s.keyPem, hasKeyPass: !!s.keyPass });

export const newId = () => crypto.randomBytes(6).toString('hex');

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.files = {
      settings: path.join(dir, 'settings.json'),
      connections: path.join(dir, 'connections.json'),
      jobs: path.join(dir, 'jobs.json'),
      ledger: path.join(dir, 'ledger.json'),
    };
    this.historyDir = path.join(dir, 'history');
    this.ledger = readJson(this.files.ledger, {});
    this.settings = { ...DEFAULT_SETTINGS, ...readJson(this.files.settings, {}) };
    this.connections = readJson(this.files.connections, []);
    this.jobs = readJson(this.files.jobs, []).map((j) => deepMerge(DEFAULT_JOB, j));
    this.historyCache = new Map();
    this.vault = null;
  }

  /** Called by the license module; null locks every saved password. */
  setVault(key) {
    this.vault = key && key.length === 32 ? key : null;
    if (!this.vault) return;
    let changed = false;
    for (const c of this.connections) {
      if (!c.sealed || c.sealed.v) continue;
      const s = unseal(c.sealed, null);
      c.sealed = seal(s, this.vault);
      c.flags = secretFlags(s);
      changed = true;
    }
    if (changed) writeJson(this.files.connections, this.connections);
  }

  get locked() {
    return !this.vault;
  }

  // ---- settings
  saveSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    writeJson(this.files.settings, this.settings);
    return this.settings;
  }

  // ---- connections
  publicConnection(c) {
    const { sealed: _sealed, flags, ...rest } = c;
    return { ...rest, ...(flags || secretFlags(unseal(c.sealed, this.vault))) };
  }

  listConnections() {
    return this.connections.map((c) => this.publicConnection(c));
  }

  getConnection(id) {
    const c = this.connections.find((x) => x.id === id);
    if (!c) return null;
    return { ...c, secret: unseal(c.sealed, this.vault) };
  }

  /** `secret` fields left undefined keep their stored value; empty string clears. */
  saveConnection(input) {
    const { secret = {}, hasPassword: _a, hasKey: _b, hasKeyPass: _c, ...data } = input;
    const idx = this.connections.findIndex((x) => x.id === data.id);
    const prev = idx >= 0 ? this.connections[idx] : null;
    const prevSecret = prev ? unseal(prev.sealed, this.vault) : {};
    const merged = { ...prevSecret };
    for (const k of ['pass', 'keyPem', 'keyPass']) if (secret[k] !== undefined) merged[k] = secret[k];
    const record = {
      ...(prev || { createdAt: Date.now() }),
      ...data,
      id: data.id || newId(),
      updatedAt: Date.now(),
      sealed: seal(merged, this.vault),
      flags: secretFlags(merged),
    };
    if (idx >= 0) this.connections[idx] = record;
    else this.connections.push(record);
    writeJson(this.files.connections, this.connections);
    return this.publicConnection(record);
  }

  patchConnection(id, patch) {
    const idx = this.connections.findIndex((x) => x.id === id);
    if (idx < 0) return;
    this.connections[idx] = { ...this.connections[idx], ...patch };
    writeJson(this.files.connections, this.connections);
  }

  deleteConnection(id) {
    if (this.jobs.some((j) => j.connectionId === id)) throw new Error('Delete the jobs that use this server first');
    this.connections = this.connections.filter((c) => c.id !== id);
    writeJson(this.files.connections, this.connections);
  }

  // ---- jobs
  getJob(id) {
    return this.jobs.find((j) => j.id === id) || null;
  }

  /** Jobs as the window sees them: the sealed database password stays here. */
  publicJob(job) {
    const { dbSealed, ...rest } = job;
    return { ...rest, hasDbPassword: !!dbSealed && !!unseal(dbSealed, this.vault).pass };
  }

  publicJobs() {
    return this.jobs.map((j) => this.publicJob(j));
  }

  dbPassword(id) {
    return unseal(this.getJob(id)?.dbSealed, this.vault).pass || '';
  }

  /** `dbPass` undefined keeps the stored database password; empty string clears it. */
  saveJob(input) {
    const { dbPass, hasDbPassword: _h, dbSealed: _s, ...data } = input;
    const idx = this.jobs.findIndex((j) => j.id === data.id);
    const prev = idx >= 0 ? this.jobs[idx] : null;
    const job = deepMerge(prev || { ...DEFAULT_JOB, createdAt: Date.now() }, data);
    if (dbPass !== undefined) job.dbSealed = dbPass ? seal({ pass: dbPass }, this.vault) : undefined;
    job.id = job.id || newId();
    job.updatedAt = Date.now();
    const pathsChanged = JSON.stringify(prev?.remotePaths || []) !== JSON.stringify(job.remotePaths || []);
    if (prev && (prev.localPath !== job.localPath || prev.remotePath !== job.remotePath || pathsChanged || prev.connectionId !== job.connectionId)) {
      job.bisync = { ...job.bisync, needsResync: true };
    }
    if (idx >= 0) this.jobs[idx] = job;
    else this.jobs.push(job);
    writeJson(this.files.jobs, this.jobs);
    return job;
  }

  patchJob(id, patch) {
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx < 0) return null;
    this.jobs[idx] = deepMerge(this.jobs[idx], patch);
    writeJson(this.files.jobs, this.jobs);
    return this.jobs[idx];
  }

  reorderJobs(ids) {
    const byId = new Map(this.jobs.map((j) => [j.id, j]));
    const next = ids.map((id) => byId.get(id)).filter(Boolean);
    for (const j of this.jobs) if (!ids.includes(j.id)) next.push(j);
    this.jobs = next;
    writeJson(this.files.jobs, this.jobs);
  }

  deleteJob(id) {
    this.jobs = this.jobs.filter((j) => j.id !== id);
    writeJson(this.files.jobs, this.jobs);
    this.historyCache.delete(id);
    fs.rmSync(path.join(this.historyDir, `${id}.json`), { force: true });
  }

  // ---- history
  history(jobId) {
    if (!this.historyCache.has(jobId)) {
      this.historyCache.set(jobId, readJson(path.join(this.historyDir, `${jobId}.json`), []));
    }
    return this.historyCache.get(jobId);
  }

  addRun(jobId, run, { ledger = true } = {}) {
    const list = [run, ...this.history(jobId)].slice(0, HISTORY_LIMIT).map((r, i) => (i >= HISTORY_ITEMS_KEEP && r.items ? { ...r, items: undefined } : r));
    this.historyCache.set(jobId, list);
    writeJson(path.join(this.historyDir, `${jobId}.json`), list);
    if (ledger) this.recordDay(jobId, run);
  }

  /** First launch after the ledger appeared: rebuild it from existing histories. */
  backfillLedger() {
    if (Object.keys(this.ledger).length || !fs.existsSync(this.historyDir)) return;
    const runs = [];
    for (const f of fs.readdirSync(this.historyDir)) {
      if (!f.endsWith('.json')) continue;
      const jobId = f.slice(0, -5);
      for (const r of readJson(path.join(this.historyDir, f), [])) runs.push([jobId, r]);
    }
    runs.sort((a, b) => (a[1].endedAt || 0) - (b[1].endedAt || 0));
    for (const [jobId, r] of runs) this.recordDay(jobId, r, { persist: false });
    if (runs.length) writeJson(this.files.ledger, this.ledger);
  }

  /**
   * Daily totals that outlive deleted jobs, so long-term charts keep their shape.
   * storage[jobId] is the last measured size of the copy on that day.
   */
  recordDay(jobId, run, { persist = true } = {}) {
    const key = dayKey(run.endedAt || run.startedAt);
    const day = (this.ledger[key] ||= { bytes: 0, files: 0, runs: 0, ok: 0, warn: 0, error: 0, stopped: 0, seconds: 0, storage: {}, versions: {}, names: {} });
    day.bytes += run.bytes || 0;
    day.files += run.files || 0;
    day.runs += 1;
    day[run.status] = (day[run.status] || 0) + 1;
    day.seconds += Math.max(0, Math.round(((run.endedAt || 0) - (run.startedAt || 0)) / 1000));
    if (typeof run.destBytes === 'number') day.storage[jobId] = run.destBytes;
    if (typeof run.versionsBytes === 'number') day.versions[jobId] = run.versionsBytes;
    const job = this.getJob(jobId);
    if (job) day.names[jobId] = job.name;
    const keys = Object.keys(this.ledger).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - LEDGER_DAYS))) delete this.ledger[k];
    if (persist) writeJson(this.files.ledger, this.ledger);
  }

  /** Light-weight summaries for the sidebar tape; items stripped. */
  historySummary(jobId, limit = 40) {
    return this.history(jobId)
      .slice(0, limit)
      .map(({ items: _items, ...r }) => r);
  }
}
