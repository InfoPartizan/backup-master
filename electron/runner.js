import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Cron } from 'croner';
import { remoteName, humanizeError, fingerprintOf } from './remotes.js';
import { LOCAL, newId } from './store.js';
import { runDumps, pruneDumps } from './dbdump.js';
import { diskIssue, isLinkFailure } from './link.js';

const VERSIONS_DIR = '_versions';

function leafName(p) {
  const name = String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || 'home';
  return name.replace(/[\\/:*?"<>|]+/g, '_') || 'home';
}
const ITEMS_LIMIT = 400;
const CHECK_LIST_LIMIT = 5000;
// Retrying these only burns time (and may trip fail2ban on the server).
const FATAL_RE = /host key mismatch|unable to authenticate|no supported methods remain|\b530\b|incorrect password|login incorrect|authentication failed|401 unauthorized|no such host|max-delete|resync/i;
const MISSING_RE = /directory not found|couldn't find directory/i;
const fsSlowCache = new Map();

/** ExFAT and FAT drop directories when many listings run at once over USB. */
function sluggishVolume(p) {
  if (!p || process.platform !== 'darwin') return false;
  if (fsSlowCache.has(p)) return fsSlowCache.get(p);
  let slow = false;
  try {
    const out = execFileSync('/usr/sbin/diskutil', ['info', p], { encoding: 'utf8', timeout: 5000 });
    slow = /File System Personality:\s*(ExFAT|MS-DOS|FAT32|NTFS)/i.test(out);
  } catch {
    slow = false;
  }
  fsSlowCache.set(p, slow);
  return slow;
}
const TRANSIENT_RE = /timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|connection lost|socket hang up|keepalive/i;

const ARCHIVE_EXT = /\.(?:sql|dump|bak|tgz|tar|gz|zip|7z|rar)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'artifact', 'dist', '.umi', VERSIONS_DIR]);

export function isArchive(name) {
  if (!name || name === '.DS_Store' || name.startsWith('._')) return false;
  return ARCHIVE_EXT.test(name);
}

/** Calendar day of the file's own upload time. The name is not read. */
export function uploadDay(ms) {
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime()) || d.getTime() <= 0) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function mtimeOf(value) {
  if (typeof value === 'number') return value > 0 ? value : 0;
  const ms = Date.parse(String(value || '').trim().replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(ms) || ms <= 0 ? 0 : ms;
}

/**
 * In one folder, archives from an earlier upload day are previous copies.
 * Archives from the newest day all stay, whatever their names are.
 */
export function staleByUpload(files) {
  const groups = new Map();
  for (const file of files) {
    const rel = String(file.rel || '').replace(/\\/g, '/');
    if (!rel || rel.split('/').some((part) => SKIP_DIRS.has(part))) continue;
    const slash = rel.lastIndexOf('/');
    const dir = slash >= 0 ? rel.slice(0, slash) : '';
    const list = groups.get(dir) || [];
    list.push({ rel, mtime: mtimeOf(file.mtime) });
    groups.set(dir, list);
  }
  const stale = [];
  for (const list of groups.values()) {
    let newest = 0;
    for (const f of list) if (f.mtime > newest) newest = f.mtime;
    const day = uploadDay(newest);
    if (!day) continue;
    for (const f of list) {
      const own = uploadDay(f.mtime);
      if (own && own !== day) stale.push(f.rel);
    }
  }
  return stale;
}

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}
function parseStamp(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}
const joinRemote = (base, sub) => (base ? `${base.replace(/\/+$/, '')}/${sub}` : sub);
export const isLocal = (job) => job?.connectionId === LOCAL;
export const isDb = (job) => job?.kind === 'db';

/** a inside b or b inside a: copying would feed on itself. */
function nested(a, b) {
  const rel = (x, y) => path.relative(path.resolve(x), path.resolve(y));
  const inside = (r) => r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  return inside(rel(a, b)) || inside(rel(b, a));
}

export function scheduleToCron(s) {
  if (!s) return '';
  const [h, m] = String(s.time || '03:00').split(':').map((x) => parseInt(x, 10) || 0);
  switch (s.kind) {
    case 'interval': {
      const every = Math.max(5, Number(s.every) || 60);
      if (every < 60) return `*/${every} * * * *`;
      const hours = Math.round(every / 60);
      return hours >= 24 ? `${m} ${h} * * *` : `${m} */${hours} * * *`;
    }
    case 'daily':
      return `${m} ${h} * * *`;
    case 'weekly': {
      const days = (s.days || []).length ? s.days : [1];
      return `${m} ${h} * * ${[...days].sort().join(',')}`;
    }
    case 'cron':
      return String(s.cron || '').trim();
    default:
      return '';
  }
}

export function nextRunsFor(expr, count = 3, from = new Date()) {
  try {
    return new Cron(expr, { paused: true }).nextRuns(count, from).map((d) => d.toISOString());
  } catch (err) {
    return { error: err.message };
  }
}

export class Runner extends EventEmitter {
  constructor({ engine, store, remotes, license }) {
    super();
    this.engine = engine;
    this.store = store;
    this.remotes = remotes;
    this.license = license;
    this.active = new Map();
    this.queue = [];
    this.progress = {};
    this.crons = new Map();
    this.watchers = new Map();
    this.timer = null;
  }

  // ---------- public state
  snapshot() {
    const running = {};
    for (const [jobId, a] of this.active) {
        running[jobId] = { runId: a.runId, kind: a.kind, startedAt: a.startedAt, attempt: a.attempt, retries: a.retryBudget, trigger: a.trigger, stopping: a.stopRequested };
    }
    const nextRuns = {};
    if (this.licensed()) for (const [jobId, c] of this.crons) {
      const n = c.nextRun();
      if (n) nextRuns[jobId] = n.toISOString();
    }
    return { running, queued: this.queue.map((q) => q.jobId), nextRuns };
  }

  changed() {
    this.emit('changed');
  }

  // ---------- spec building
  /** More than one server folder, copied into separate subfolders of the local destination. */
  sources(job) {
    if (!job || isLocal(job) || isDb(job) || job.direction === 'bisync') return [job?.remotePath || ''];
    const list = [...new Set((Array.isArray(job.remotePaths) ? job.remotePaths : []).map((p) => String(p ?? '')))];
    return list.length > 1 ? list : [job.remotePath || ''];
  }

  destFor(job, source, index, sources) {
    if (!sources || sources.length < 2 || job.direction !== 'download') return job.localPath;
    const leaves = sources.map((s) => leafName(s));
    const name = leaves[index];
    const uniq = leaves.filter((n) => n === name).length > 1 ? `${name}-${index + 1}` : name;
    return path.join(job.localPath, uniq);
  }

  remoteFs(job, sub = '', source) {
    const base = source !== undefined ? source : job.remotePath;
    if (isLocal(job)) return sub ? path.join(base, sub) : base;
    return `${remoteName(job.connectionId)}:${sub ? joinRemote(base, sub) : base}`;
  }

  buildConfig(job) {
    const c = {};
    const p = job.perf || {};
    if (p.transfers) c.Transfers = Number(p.transfers);
    if (p.checkers) c.Checkers = Number(p.checkers);
    if (p.multiThread) c.MultiThreadStreams = Number(p.multiThread);
    if (p.lowLevelRetries) c.LowLevelRetries = Number(p.lowLevelRetries);
    if (p.timeout) c.Timeout = String(p.timeout);
    c.ConnectTimeout = '30s';
    if (job.compare === 'checksum') c.CheckSum = true;
    if (job.compare === 'size') c.SizeOnly = true;
    if (job.skipNewerOnDest) c.UpdateOlder = true;
    if (job.ignoreExisting) c.IgnoreExisting = true;
    if (job.safety?.maxDelete) c.MaxDelete = Number(job.safety.maxDelete);
    if (job.safety?.maxTransfer) c.MaxTransfer = String(job.safety.maxTransfer);
    return c;
  }

  buildFilter(job) {
    const f = job.filters || {};
    const out = { ExcludeRule: [`/${VERSIONS_DIR}/**`] };
    const clean = (list) => (list || []).map((s) => String(s).trim()).filter(Boolean);
    out.ExcludeRule.push(...clean(f.exclude));
    if (f.skipHidden) out.ExcludeRule.push('.*', '.*/**');
    const include = clean(f.include);
    if (include.length) {
      // Include rules flip rclone into whitelist mode; excludes must go first.
      out.FilterRule = [...out.ExcludeRule.map((r) => `- ${r}`), ...include.map((r) => `+ ${r}`), '- **'];
      delete out.ExcludeRule;
    }
    if (f.minSize) out.MinSize = String(f.minSize);
    if (f.maxSize) out.MaxSize = String(f.maxSize);
    if (f.maxAge) out.MaxAge = String(f.maxAge);
    if (f.minAge) out.MinAge = String(f.minAge);
    if (f.excludeIfPresent) out.ExcludeFile = [String(f.excludeIfPresent)];
    return out;
  }

  endpoints(job) {
    const remote = this.remoteFs(job);
    const local = job.localPath;
    return job.direction === 'upload' ? { src: local, dst: remote } : { src: remote, dst: local };
  }

  buildCall(job, runStamp, source, sources) {
    const config = this.buildConfig(job);
    const filter = this.buildFilter(job);
    if (job.direction === 'bisync') {
      return {
        method: 'sync/bisync',
        params: {
          path1: job.localPath,
          path2: this.remoteFs(job),
          resync: !!job.bisync?.needsResync,
          resyncMode: job.bisync?.needsResync ? 'newer' : undefined,
          conflictResolve: job.bisync?.conflict || 'newer',
          conflictLoser: 'num',
          createEmptySrcDirs: true,
          resilient: true,
          recover: true,
          compare: job.compare === 'checksum' ? 'size,modtime,checksum' : job.compare === 'size' ? 'size' : 'size,modtime',
          _config: config,
          _filter: filter,
        },
      };
    }
    const many = Array.isArray(sources) && sources.length > 1 && source !== undefined;
    const index = many ? sources.indexOf(source) : 0;
    const remote = many ? this.remoteFs(job, '', source) : this.remoteFs(job);
    const local = many ? this.destFor(job, source, index, sources) : job.localPath;
    const src = job.direction === 'upload' ? local : remote;
    const dst = job.direction === 'upload' ? remote : local;
    if (job.versions?.enabled) {
      config.BackupDir = job.direction === 'upload' ? this.remoteFs(job, `${VERSIONS_DIR}/${runStamp}`, many ? source : undefined) : path.join(local, VERSIONS_DIR, runStamp);
    }
    const slowDisk = [src, dst].some((p) => typeof p === 'string' && !p.includes(':') && sluggishVolume(p));
    if (slowDisk) {
      config.Checkers = Math.min(Number(config.Checkers || 8), 2);
      config.Transfers = Math.min(Number(config.Transfers || 4), 2);
    }
    return {
      method: job.mirror ? 'sync/sync' : 'sync/copy',
      params: { srcFs: src, dstFs: dst, createEmptySrcDirs: true, _config: config, _filter: filter },
    };
  }

  licensed() {
    return this.license.entitled() && !this.store.locked;
  }

  validate(job) {
    if (!this.licensed()) return 'Backups are not running.';
    if (!job) return 'Job not found';
    if (isDb(job)) {
      const conn = this.store.getConnection(job.connectionId);
      if (!conn) return 'Connection was removed. Choose another one in the job settings.';
      if (conn.type !== 'sftp') return 'Databases are copied only over SSH (an SFTP connection)';
      if (!job.localPath) return 'Choose a folder for the dumps';
      if (!['mysql', 'postgres'].includes(job.db?.engine)) return 'Choose a database engine';
      return diskIssue(job);
    }
    if (isLocal(job)) {
      if (!job.remotePath || !path.isAbsolute(job.remotePath)) return 'Choose the source folder';
      if (job.localPath && nested(job.remotePath, job.localPath)) return 'The backup folder cannot sit inside the source folder, or the other way around';
      const unplugged = diskIssue(job);
      if (unplugged) return unplugged;
      if (job.direction !== 'upload' && !fs.existsSync(job.remotePath)) return `Folder not found: ${job.remotePath}. If this is an external disk, plug it in.`;
    } else if (!this.store.getConnection(job.connectionId)) return 'Connection was removed. Choose another one in the job settings.';
    if (!job.localPath) return 'Choose a folder on this computer';
    if (job.direction !== 'download' && !fs.existsSync(job.localPath)) return `Folder not found: ${job.localPath}`;
    const unplugged = diskIssue(job);
    if (unplugged) return unplugged;
    if (this.engine.state !== 'ready') return 'The engine is still starting';
    return '';
  }

  // ---------- run lifecycle
  enqueue(jobId, trigger = 'manual') {
    if (this.active.has(jobId) || this.queue.some((q) => q.jobId === jobId)) return { ok: true, already: true };
    const job = this.store.getJob(jobId);
    const problem = this.validate(job);
    if (problem) {
      // Without a license scheduled runs are skipped silently: one banner beats a history full of failures.
      if (trigger !== 'manual' && this.licensed()) this.recordFailure(job, trigger, problem);
      if (diskIssue(job) || isLinkFailure(problem)) this.noteLink(job, diskIssue(job) ? 'disk' : 'server', problem);
      return { ok: false, error: problem };
    }
    this.queue.push({ jobId, trigger });
    this.pump();
    this.changed();
    return { ok: true };
  }

  pump() {
    const limit = Math.max(1, Number(this.store.settings.maxParallel) || 2);
    while (this.queue.length && this.countRuns() < limit) {
      const next = this.queue.shift();
      this.start(next.jobId, next.trigger).catch((err) => {
        this.active.delete(next.jobId);
        this.recordFailure(this.store.getJob(next.jobId), next.trigger, humanizeError(err.message), err.message);
        this.changed();
      });
    }
  }

  countRuns() {
    let n = 0;
    for (const a of this.active.values()) if (a.kind === 'run') n += 1;
    return n;
  }

  async start(jobId, trigger, prev) {
    const job = this.store.getJob(jobId);
    if (isDb(job)) return this.startDb(job, trigger);
    const runStamp = prev?.stamp || stamp();
    const runId = prev?.runId || newId();
    const group = `run/${runId}`;
    const sources = this.sources(job);
    const multi = sources.length > 1;
    const entry = prev || { kind: 'run', runId, group, stamp: runStamp, trigger, startedAt: Date.now(), attempt: 1, stopRequested: false, errors: [] };
    if (multi && !entry.segments) {
      entry.segments = sources;
      entry.seg = 0;
      entry.acc = { bytes: 0, files: 0, checks: 0, deletes: 0, moved: 0, errors: 0, items: [] };
    }
    const source = entry.segments ? entry.segments[entry.seg || 0] : undefined;
    const { method, params } = this.buildCall(job, runStamp, source, entry.segments);
    if (job.versions?.enabled === false) await this.keepLatestUpload(job, params, source, entry.segments).catch((err) => {
      this.engine.pushLog(JSON.stringify({ level: 'error', msg: `old archives ${jobId}: ${err.message}` }));
    });
    this.active.set(jobId, entry);
    this.changed();
    const res = await this.engine.rc(method, { ...params, _async: true, _group: group });
    entry.rcJobId = res.jobid;
    this.ensurePolling();
  }

  async keepLatestUpload(job, params, source, sources) {
    const many = Array.isArray(sources) && sources.length > 1 && source !== undefined;
    const index = many ? sources.indexOf(source) : 0;
    const src = job.direction === 'upload' ? (many ? this.destFor(job, source, index, sources) : job.localPath) : (many ? this.remoteFs(job, '', source) : this.remoteFs(job));
    const dst = job.direction === 'upload' ? (many ? this.remoteFs(job, '', source) : this.remoteFs(job)) : (many ? this.destFor(job, source, index, sources) : job.localPath);
    const localSrc = typeof src === 'string' && !src.includes(':');
    const files = localSrc ? await this.localFiles(src) : await this.remoteFiles(src);
    const stale = staleByUpload(files);
    if (!stale.length) return;
    const rules = stale.map((rel) => `/${rel}`);
    if (params._filter?.FilterRule) {
      const tail = params._filter.FilterRule.at(-1) === '- **' ? params._filter.FilterRule.slice(0, -1) : params._filter.FilterRule;
      params._filter.FilterRule = [...rules.map((rule) => `- ${rule}`), ...tail, '- **'];
    } else {
      params._filter = params._filter || {};
      params._filter.ExcludeRule = [...(params._filter.ExcludeRule || []), ...rules];
    }
    const destLocal = typeof dst === 'string' && !dst.includes(':');
    for (const rel of stale) {
      if (destLocal) {
        const full = path.join(dst, rel);
        await fs.promises.rm(full, { force: true }).catch(() => {});
        await fs.promises.rm(path.join(path.dirname(full), `._${path.basename(full)}`), { force: true }).catch(() => {});
      } else await this.engine.rc('operations/deletefile', { fs: dst, remote: rel }).catch(() => {});
    }
    this.engine.pushLog(JSON.stringify({ level: 'info', msg: `Not kept: removed archives from earlier uploads, ${stale.length}` }));
  }

  async localFiles(root) {
    const out = [];
    const walk = async (dir, relDir) => {
      let entries = [];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (SKIP_DIRS.has(ent.name)) continue;
        const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
        if (ent.isDirectory()) await walk(path.join(dir, ent.name), rel);
        else if (ent.isFile() && isArchive(ent.name)) {
          let mtime = 0;
          try {
            mtime = (await fs.promises.stat(path.join(dir, ent.name))).mtimeMs;
          } catch {
            mtime = 0;
          }
          out.push({ rel, mtime });
        }
      }
    };
    await walk(root, '');
    return out;
  }

  async remoteFiles(fsRoot) {
    const res = await this.engine.rc('operations/list', { fs: fsRoot, remote: '', opt: { recurse: true, filesOnly: true } }, { timeout: 300000 });
    return (res.list || []).filter((e) => !e.IsDir).map((e) => {
      const rel = String(e.Path || e.Name || '').replace(/\\/g, '/');
      return { rel, mtime: mtimeOf(e.ModTime) };
    }).filter((file) => isArchive(file.rel.slice(file.rel.lastIndexOf('/') + 1)));
  }

  async stop(jobId) {
    const queued = this.queue.findIndex((q) => q.jobId === jobId);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
      this.changed();
      return;
    }
    const a = this.active.get(jobId);
    if (!a) return;
    a.stopRequested = true;
    this.changed();
    if (a.abort) {
      a.abort.abort();
      return;
    }
    if (a.retryTimer) {
      clearTimeout(a.retryTimer);
      a.retryTimer = null;
      await this.finalize(jobId, a, { error: 'context canceled' });
      return;
    }
    if (a.rcJobId) await this.engine.rc('job/stop', { jobid: a.rcJobId }).catch(() => {});
  }

  ensurePolling() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((err) => this.engine.pushLog(JSON.stringify({ level: 'error', msg: `runner tick: ${err.stack || err.message}` })));
    }, 800);
    this.emit('busy', true);
  }

  async tick() {
    if (!this.active.size) {
      clearInterval(this.timer);
      this.timer = null;
      this.progress = {};
      this.emit('progress', {});
      this.emit('busy', false);
      return;
    }
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.collect();
    } finally {
      this.ticking = false;
    }
  }

  async collect() {
    const out = {};
    for (const [jobId, a] of [...this.active]) {
      if (a.abort) {
        if (a.dump) out[jobId] = this.dumpProgress(a);
        continue;
      }
      if (!a.rcJobId || a.finalizing) continue;
      let status;
      try {
        status = await this.engine.rc('job/status', { jobid: a.rcJobId }, { timeout: 4000 });
        a.pollFailures = 0;
      } catch (err) {
        if (/job not found/i.test(err.message)) status = { finished: true, error: 'The engine restarted during the copy' };
        else if ((a.pollFailures = (a.pollFailures || 0) + 1) >= 25) status = { finished: true, error: `The engine is not responding: ${err.message}` };
        else continue;
      }
      if (status.finished) {
        if (a.kind === 'check') a.resolve?.(status);
        else {
          a.finalizing = true;
          try {
            await this.finalize(jobId, a, status);
          } catch (err) {
            this.engine.pushLog(JSON.stringify({ level: 'error', msg: `runner finalize ${jobId}: ${err.stack || err.message}` }));
            this.active.delete(jobId);
            this.changed();
          } finally {
            a.finalizing = false;
          }
        }
        continue;
      }
      const s = await this.engine.rc('core/stats', { group: a.group }, { timeout: 4000 }).catch(() => null);
      if (!s) continue;
      out[jobId] = {
        kind: a.kind,
        bytes: (s.bytes || 0) + (a.acc?.bytes || 0),
        totalBytes: s.totalBytes || 0,
        speed: s.speed || 0,
        eta: s.eta ?? null,
        transfers: s.transfers || 0,
        totalTransfers: s.totalTransfers || 0,
        checks: s.checks || 0,
        totalChecks: s.totalChecks || 0,
        listed: s.listed || 0,
        deletes: s.deletes || 0,
        errors: s.errors || 0,
        elapsed: s.elapsedTime || 0,
        lastError: s.lastError ? humanizeError(s.lastError) : '',
        attempt: a.attempt,
        transferring: (s.transferring || []).slice(0, 12).map((t) => ({
          name: t.name,
          size: t.size,
          bytes: t.bytes,
          percentage: t.percentage,
          speed: t.speedAvg || t.speed || 0,
          eta: t.eta ?? null,
        })),
      };
    }
    this.progress = out;
    this.emit('progress', out);
  }

  async finalize(jobId, a, status) {
    const job = this.store.getJob(jobId);
    const stats = (await this.engine.rc('core/stats', { group: a.group }).catch(() => null)) || {};
    const raw = status.error || '';
    if (a.segments && a.seg < a.segments.length - 1 && !raw && !a.stopRequested) {
      a.acc = a.acc || { bytes: 0, files: 0, checks: 0, deletes: 0, moved: 0, errors: 0, items: [] };
      a.acc.bytes += stats.bytes || 0;
      a.acc.files += stats.transfers || 0;
      a.acc.checks += stats.checks || 0;
      a.acc.deletes += stats.deletes || 0;
      a.acc.moved += stats.renames || 0;
      a.acc.errors += stats.errors || 0;
      const moved = (await this.engine.rc('core/transferred', { group: a.group }).catch(() => ({}))).transferred || [];
      a.acc.items.push(
        ...moved
          .filter((t) => t.what !== 'checking' || t.error)
          .map((t) => ({ name: t.name, size: t.size, what: t.what, error: t.error ? humanizeError(t.error) : '' })),
      );
      await this.engine.rc('core/stats-delete', { group: a.group }).catch(() => {});
      a.seg += 1;
      a.rcJobId = null;
      await this.start(jobId, a.trigger, a);
      return;
    }
    const retries = Number(job?.perf?.retries ?? 3);
    const marchMiss = /march failed/i.test(raw) && MISSING_RE.test(raw);
    const fatal = !!stats.fatalError || FATAL_RE.test(raw) || (MISSING_RE.test(raw) && !marchMiss);
    const budget = marchMiss ? 1 : retries;
    if (raw && !a.stopRequested && !fatal && a.attempt <= budget && job) {
      a.acc = a.acc || { bytes: 0, files: 0, checks: 0, deletes: 0, moved: 0, errors: 0, items: [] };
      a.acc.bytes += stats.bytes || 0;
      a.acc.files += stats.transfers || 0;
      a.acc.checks += stats.checks || 0;
      a.acc.deletes += stats.deletes || 0;
      a.acc.moved += stats.renames || 0;
      await this.engine.rc('core/stats-delete', { group: a.group }).catch(() => {});
      a.errors.push(raw);
      a.retryBudget = budget;
      a.attempt += 1;
      a.rcJobId = null;
      a.retryTimer = setTimeout(() => {
        a.retryTimer = null;
        this.start(jobId, a.trigger, a).catch((err) => this.finalize(jobId, a, { error: err.message }));
      }, Math.min(5000 * a.attempt, 30000));
      this.changed();
      return;
    }

    const transferred = (await this.engine.rc('core/transferred', { group: a.group }).catch(() => ({}))).transferred || [];
    await this.engine.rc('core/stats-delete', { group: a.group }).catch(() => {});
    this.active.delete(jobId);

    const items = [...(a.acc?.items || []), ...transferred
      .filter((t) => t.what !== 'checking' || t.error)
      .map((t) => ({ name: t.name, size: t.size, what: t.what, error: t.error ? humanizeError(t.error) : '' }))].slice(-ITEMS_LIMIT);

    let state = 'ok';
    if (a.stopRequested) state = 'stopped';
    else if (raw) state = (stats.transfers || 0) > 0 ? 'warn' : 'error';
    else if (stats.errors) state = 'warn';

    const run = {
      id: a.runId,
      startedAt: a.startedAt,
      endedAt: Date.now(),
      trigger: a.trigger,
      status: state,
      attempts: a.attempt,
      bytes: (stats.bytes || 0) + (a.acc?.bytes || 0),
      files: (stats.transfers || 0) + (a.acc?.files || 0),
      checks: (stats.checks || 0) + (a.acc?.checks || 0),
      deletes: (stats.deletes || 0) + (a.acc?.deletes || 0),
      moved: (stats.renames || 0) + (a.acc?.moved || 0),
      errors: (stats.errors || 0) + (a.acc?.errors || 0),
      speed: stats.elapsedTime ? Math.round((stats.bytes || 0) / stats.elapsedTime) : 0,
      error: state === 'stopped' ? '' : raw ? humanizeError(raw) : '',
      rawError: raw,
      versionsDir: job?.versions?.enabled && job.direction !== 'bisync' && (stats.renames || 0) > 0 ? a.stamp : '',
      items,
    };

    if (job) {
      const keepVersions = !!job.versions?.enabled && job.direction !== 'bisync' && !isDb(job);
      if (!keepVersions && (state === 'ok' || state === 'warn')) await this.dropVersions(job);
      if (job.direction !== 'upload' && state !== 'stopped') Object.assign(run, await this.measureLocal(job));
      this.store.addRun(jobId, run);
      const patch = { lastRun: { id: run.id, startedAt: run.startedAt, endedAt: run.endedAt, status: run.status, bytes: run.bytes, files: run.files, error: run.error } };
      if (job.direction === 'bisync') {
        if (state === 'ok' && job.bisync?.needsResync) patch.bisync = { needsResync: false };
        if (/resync/i.test(raw)) patch.bisync = { needsResync: true };
      }
      this.store.patchJob(jobId, patch);
      this.touchLink(job, state, raw);
      this.remotes.harvest(job.connectionId).catch(() => {});
      if (state !== 'stopped' && keepVersions) this.pruneVersions(job).catch(() => {});
      this.emit('finished', { job, run });
    }
    this.changed();
    this.pump();
  }

  recordFailure(job, trigger, message, rawError = '') {
    if (!job) return;
    const now = Date.now();
    const run = { id: newId(), startedAt: now, endedAt: now, trigger, status: 'error', attempts: 0, bytes: 0, files: 0, checks: 0, deletes: 0, moved: 0, errors: 1, speed: 0, error: message, rawError, items: [] };
    this.store.addRun(job.id, run);
    this.store.patchJob(job.id, { lastRun: { id: run.id, startedAt: now, endedAt: now, status: 'error', bytes: 0, files: 0, error: message } });
    this.emit('finished', { job, run });
    this.changed();
  }

  // ---------- database dumps
  async startDb(job, trigger) {
    const conn = this.store.getConnection(job.connectionId);
    const entry = { kind: 'run', runId: newId(), stamp: stamp(), trigger, startedAt: Date.now(), attempt: 1, stopRequested: false, errors: [], abort: new AbortController(), dump: null };
    this.active.set(job.id, entry);
    this.changed();
    this.ensurePolling();
    const retries = Number(job.perf?.retries ?? 3);
    let res;
    for (;;) {
      try {
        res = await runDumps({
          job,
          conn,
          secret: conn.secret,
          pass: this.store.dbPassword(job.id),
          stamp: entry.stamp,
          signal: entry.abort.signal,
          onProgress: (p) => (entry.dump = p),
          onHostKey: (keys) => this.store.patchConnection(conn.id, { hostKeys: keys, hostFingerprint: fingerprintOf(keys) }),
        });
      } catch (err) {
        res = { results: [], error: humanizeError(err.message), rawError: err.message };
      }
      const transient = res.error && !res.results.length && TRANSIENT_RE.test(res.rawError || '');
      if (!transient || entry.abort.signal.aborted || entry.attempt > retries) break;
      entry.errors.push(res.rawError);
      entry.attempt += 1;
      this.changed();
      await new Promise((r) => {
        const t = setTimeout(r, Math.min(5000 * entry.attempt, 30000));
        entry.abort.signal.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
      });
      if (entry.abort.signal.aborted) break;
    }
    await this.finalizeDb(job.id, entry, res);
  }

  dumpProgress(a) {
    const p = a.dump;
    const elapsed = (Date.now() - a.startedAt) / 1000;
    const bytes = p.sumPacked + p.packed;
    const speed = elapsed ? Math.round(bytes / elapsed) : 0;
    return {
      kind: 'run',
      bytes,
      totalBytes: 0,
      speed,
      eta: null,
      transfers: p.done,
      totalTransfers: p.total,
      checks: 0,
      totalChecks: 0,
      listed: 0,
      deletes: 0,
      errors: 0,
      elapsed,
      lastError: '',
      attempt: a.attempt,
      transferring: p.current && p.done < p.total
        ? [{ name: p.current, size: p.estimate, bytes: p.raw, percentage: p.estimate ? Math.min(99, Math.round((p.raw / p.estimate) * 100)) : 0, speed, eta: null }]
        : [],
    };
  }

  async finalizeDb(jobId, a, res) {
    this.active.delete(jobId);
    const job = this.store.getJob(jobId);
    const ok = res.results.filter((r) => r.ok);
    const failed = res.results.filter((r) => !r.ok);
    let state = 'ok';
    if (a.stopRequested) state = 'stopped';
    else if (!ok.length) state = 'error';
    else if (failed.length || res.error) state = 'warn';
    const bytes = res.results.reduce((s, r) => s + (r.bytes || 0), 0);
    const seconds = (Date.now() - a.startedAt) / 1000;
    const error = state === 'stopped' ? '' : res.error || (failed[0] ? `${failed[0].db}: ${failed[0].error}` : '');
    const run = {
      id: a.runId,
      startedAt: a.startedAt,
      endedAt: Date.now(),
      trigger: a.trigger,
      status: state,
      attempts: a.attempt,
      bytes,
      files: ok.length,
      checks: 0,
      deletes: 0,
      moved: 0,
      errors: state === 'stopped' ? 0 : failed.length + (res.error ? 1 : 0),
      speed: seconds ? Math.round(bytes / seconds) : 0,
      error,
      rawError: res.rawError || failed[0]?.rawError || '',
      items: res.results.map((r) => ({ name: r.file && job ? path.relative(job.localPath, r.file) : r.db, size: r.bytes || 0, what: 'dump', error: r.error || '' })),
    };
    if (job) {
      if (ok.length) {
        try {
          pruneDumps(job.localPath, job.keep);
        } catch (err) {
          this.engine.pushLog(JSON.stringify({ level: 'error', msg: `prune dumps ${jobId}: ${err.message}` }));
        }
      }
      if (state !== 'stopped') Object.assign(run, await this.measureLocal(job));
      this.store.addRun(jobId, run);
      this.store.patchJob(jobId, { lastRun: { id: run.id, startedAt: run.startedAt, endedAt: run.endedAt, status: run.status, bytes: run.bytes, files: run.files, error: run.error } });
      this.touchLink(job, state, res.rawError || error);
      this.emit('finished', { job, run });
    }
    this.changed();
    this.pump();
  }

  /**
   * Remember that the save disk or the server cannot be reached.
   * A check records it once in history (without counting as a backup) so statistics keep the text
   * after the connection returns. A later successful copy or probe clears the badge.
   */
  noteLink(job, side, error, { history = false } = {}) {
    if (!job) return;
    const prev = job.link;
    if (!error) {
      if (prev && !prev.ok) {
        this.store.patchJob(job.id, { link: { ok: true, at: Date.now(), side, error: '' } });
        this.changed();
      }
      return;
    }
    const same = prev && !prev.ok && prev.error === error && prev.side === side;
    if (!same) this.store.patchJob(job.id, { link: { ok: false, at: Date.now(), side, error, logged: !!history } });
    else if (history && !prev.logged) this.store.patchJob(job.id, { link: { logged: true } });
    if (history && (!same || !prev?.logged)) {
      const now = Date.now();
      this.store.addRun(
        job.id,
        {
          id: newId(),
          startedAt: now,
          endedAt: now,
          trigger: 'manual',
          status: 'error',
          kind: 'link',
          attempts: 0,
          bytes: 0,
          files: 0,
          checks: 0,
          deletes: 0,
          moved: 0,
          errors: 1,
          speed: 0,
          error,
        },
        { ledger: false },
      );
    }
    if (!same || (history && !prev?.logged)) this.changed();
  }

  touchLink(job, state, raw) {
    if (!job || state === 'stopped') return;
    if (state === 'ok' || state === 'warn') this.noteLink(job, job.link?.side || 'server', '');
    else if (state === 'error' && (diskIssue(job) || isLinkFailure(raw))) this.noteLink(job, diskIssue(job) ? 'disk' : 'server', diskIssue(job) || humanizeError(raw));
  }

  watchLinks() {
    if (this.linkTimer) return;
    this.probeLinks().catch(() => {});
    this.linkTimer = setInterval(() => this.probeLinks().catch(() => {}), 20000);
  }

  async probeLinks() {
    if (this.probing) return;
    this.probing = true;
    try {
      for (const job of this.store.jobs) {
        if (this.active.has(job.id)) continue;
        const disk = diskIssue(job);
        if (disk) {
          this.noteLink(job, 'disk', disk);
          continue;
        }
        if (isLocal(job)) {
          this.noteLink(job, 'disk', '');
          continue;
        }
        if (this.engine.state !== 'ready') continue;
        const prev = job.link;
        if (prev && Date.now() - prev.at < 90000 && (prev.ok || prev.side === 'server')) continue;
        await this.probeServer(job);
      }
    } finally {
      this.probing = false;
    }
  }

  async probeServer(job) {
    const conn = this.store.getConnection(job.connectionId);
    if (!conn) return this.noteLink(job, 'server', 'Connection was removed. Choose another one in the job settings.');
    const remote = job.kind === 'db' ? `${remoteName(job.connectionId)}:` : this.remoteFs(job);
    try {
      await this.engine.rc('operations/list', { fs: remote, remote: '', opt: { dirsOnly: true } }, { timeout: 12000 });
      this.noteLink(job, 'server', '');
    } catch (err) {
      this.noteLink(job, 'server', humanizeError(err.message));
    }
  }

  // ---------- preview (operations/check)
  async check(jobId) {
    const job = this.store.getJob(jobId);
    const problem = this.validate(job);
    if (problem) {
      if (diskIssue(job) || isLinkFailure(problem)) this.noteLink(job, diskIssue(job) ? 'disk' : 'server', problem, { history: true });
      return { ok: false, error: problem };
    }
    if (isDb(job)) return { ok: false, error: 'Databases do not need a compare: every run is a full dump' };
    if (this.active.has(jobId)) return { ok: false, error: 'This job is already running' };
    const unplugged = diskIssue(job);
    if (unplugged) {
      this.noteLink(job, 'disk', unplugged, { history: true });
      return { ok: false, error: unplugged };
    }
    if (job.direction === 'download' && job.localPath && !fs.existsSync(job.localPath)) {
      try {
        fs.mkdirSync(job.localPath, { recursive: true });
      } catch (err) {
        const msg = `Could not create the backup folder: ${err.message}`;
        this.noteLink(job, 'disk', msg, { history: true });
        return { ok: false, error: msg };
      }
    }
    const runId = newId();
    const entry = { kind: 'check', runId, group: `check/${runId}`, trigger: 'manual', startedAt: Date.now(), attempt: 1, stopRequested: false, errors: [] };
    this.active.set(jobId, entry);
    this.changed();
    const sources = this.sources(job);
    const many = sources.length > 1 && job.direction === 'download';
    const pairs = many
      ? sources.map((source, i) => ({ src: this.remoteFs(job, '', source), dst: this.destFor(job, source, i, sources), prefix: `${leafName(source)}/` }))
      : [job.direction === 'upload' ? { src: job.localPath, dst: this.remoteFs(job), prefix: '' } : { src: this.remoteFs(job), dst: job.localPath, prefix: '' }];
    const config = this.buildConfig(job);
    const merged = { missingOnDst: [], missingOnSrc: [], differ: [], error: [], checks: 0, hashType: '' };
    try {
      for (const pair of pairs) {
        if (many && !fs.existsSync(pair.dst)) fs.mkdirSync(pair.dst, { recursive: true });
        const done = new Promise((resolve) => {
          entry.resolve = resolve;
        });
        const res = await this.engine.rc('operations/check', {
          srcFs: pair.src,
          dstFs: pair.dst,
          combined: false,
          missingOnSrc: true,
          missingOnDst: true,
          differ: true,
          match: false,
          error: true,
          _config: config,
          _filter: this.buildFilter(job),
          _async: true,
          _group: entry.group,
        });
        entry.rcJobId = res.jobid;
        this.ensurePolling();
        const status = await done;
        const stats = (await this.engine.rc('core/stats', { group: entry.group }).catch(() => null)) || {};
        await this.engine.rc('core/stats-delete', { group: entry.group }).catch(() => {});
        entry.rcJobId = null;
        if (entry.stopRequested) return { ok: false, stopped: true };
        const out = status.output || {};
        if (status.error && !/differences found|files missing|errors while checking/i.test(status.error) && !out.missingOnDst) {
          const msg = humanizeError(status.error);
          if (isLinkFailure(status.error) || diskIssue(job)) this.noteLink(job, diskIssue(job) ? 'disk' : 'server', diskIssue(job) || msg, { history: true });
          return { ok: false, error: msg, raw: status.error };
        }
        const tag = (list) => (list || []).map((name) => `${pair.prefix}${name}`);
        merged.missingOnDst.push(...tag(out.missingOnDst));
        merged.missingOnSrc.push(...tag(out.missingOnSrc));
        merged.differ.push(...tag(out.differ));
        merged.error.push(...tag(out.error));
        merged.checks += stats.checks || 0;
        merged.hashType = merged.hashType || out.hashType || '';
      }
      this.noteLink(job, isLocal(job) ? 'disk' : 'server', '');
      const cut = (list) => ({ count: list.length, items: list.slice(0, CHECK_LIST_LIMIT) });
      return {
        ok: true,
        at: Date.now(),
        hashType: merged.hashType,
        checked: merged.checks,
        direction: job.direction,
        mirror: !!job.mirror,
        newFiles: cut(merged.missingOnDst),
        changed: cut(merged.differ),
        extra: cut(merged.missingOnSrc),
        errors: cut(merged.error),
      };
    } catch (err) {
      const msg = humanizeError(err.message);
      if (isLinkFailure(err.message) || diskIssue(job)) this.noteLink(job, diskIssue(job) ? 'disk' : 'server', diskIssue(job) || msg, { history: true });
      return { ok: false, error: msg, raw: err.message };
    } finally {
      this.active.delete(jobId);
      this.changed();
    }
  }

  // ---------- versions
  /** Where this job parks previous copies: one folder per destination. */
  versionPlaces(job) {
    const sources = this.sources(job);
    const many = sources.length > 1;
    if (job.direction === 'upload') {
      return sources.map((source) => ({
        kind: 'remote',
        parent: this.remoteFs(job, '', many ? source : undefined),
        dir: this.remoteFs(job, VERSIONS_DIR, many ? source : undefined),
      }));
    }
    const roots = many ? sources.map((s, i) => this.destFor(job, s, i, sources)) : [job.localPath];
    return roots.filter(Boolean).map((root) => ({ kind: 'local', dir: path.join(root, VERSIONS_DIR) }));
  }

  async pruneVersions(job) {
    const keep = Number(job.versions?.keepDays) || 0;
    if (!keep) return;
    const cutoff = Date.now() - keep * 86400000;
    for (const place of this.versionPlaces(job)) {
      if (place.kind === 'local') {
        if (!fs.existsSync(place.dir)) continue;
        for (const name of fs.readdirSync(place.dir)) {
          const d = parseStamp(name);
          if (d && d.getTime() < cutoff) fs.rmSync(path.join(place.dir, name), { recursive: true, force: true });
        }
      } else {
        const res = await this.engine.rc('operations/list', { fs: place.dir, remote: '', opt: { dirsOnly: true } }).catch(() => null);
        for (const e of res?.list || []) {
          const d = parseStamp(e.Name);
          if (d && d.getTime() < cutoff) await this.engine.rc('operations/purge', { fs: place.dir, remote: e.Name }).catch(() => {});
        }
      }
    }
  }

  /** Versions are off: the folder kept for the previous term goes away on the next good run. */
  async dropVersions(job) {
    if (isDb(job) || job.direction === 'bisync') return;
    for (const place of this.versionPlaces(job)) {
      if (place.kind === 'local') {
        if (fs.existsSync(place.dir)) fs.rmSync(place.dir, { recursive: true, force: true });
      } else {
        await this.engine.rc('operations/purge', { fs: place.parent, remote: VERSIONS_DIR }).catch(() => {});
      }
    }
  }

  /** Size of the local copy (including _versions) right after a run, for growth charts. */
  async measureLocal(job) {
    if (!job.localPath || !fs.existsSync(job.localPath)) return {};
    const size = (p) => this.engine.rc('operations/size', { fs: p }, { timeout: 120000 }).catch(() => null);
    const total = await size(job.localPath);
    if (!total) return {};
    const vdir = path.join(job.localPath, VERSIONS_DIR);
    const versions = fs.existsSync(vdir) ? await size(vdir) : { bytes: 0 };
    return { destBytes: total.bytes || 0, destFiles: total.count || 0, versionsBytes: versions?.bytes || 0 };
  }

  versionsList(job) {
    if (isDb(job) || job.direction !== 'download') return [];
    const dir = path.join(job.localPath, VERSIONS_DIR);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((n) => parseStamp(n))
      .sort()
      .reverse()
      .map((n) => ({ name: n, at: parseStamp(n).toISOString(), path: path.join(dir, n) }));
  }

  // ---------- scheduling
  reschedule() {
    for (const c of this.crons.values()) c.stop();
    this.crons.clear();
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
    if (this.store.settings.paused) return this.changed();
    for (const job of this.store.jobs) {
      if (job.schedule?.kind === 'onchange') {
        if (!isDb(job)) this.watch(job);
        continue;
      }
      const expr = scheduleToCron(job.schedule);
      if (!expr) continue;
      try {
        this.crons.set(job.id, new Cron(expr, { protect: true }, () => this.enqueue(job.id, 'schedule')));
      } catch {
        /* invalid cron is surfaced in the editor */
      }
    }
    this.changed();
  }

  /** Folders on this computer whose changes should trigger the job. */
  watchedDirs(job) {
    const dirs = [];
    if (job.direction !== 'download') dirs.push(job.localPath);
    if (isLocal(job) && job.direction !== 'upload') dirs.push(job.remotePath);
    return dirs.filter((d) => d && fs.existsSync(d));
  }

  watch(job) {
    let timer = null;
    const fire = (_ev, file) => {
      if (file && String(file).split(/[\\/]/)[0] === VERSIONS_DIR) return;
      clearTimeout(timer);
      timer = setTimeout(() => this.enqueue(job.id, 'change'), Math.max(3, Number(job.schedule.debounce) || 20) * 1000);
    };
    const list = [];
    for (const dir of this.watchedDirs(job)) {
      try {
        const w = fs.watch(dir, { recursive: true }, fire);
        w.on('error', () => {});
        list.push(w);
      } catch {
        /* recursive watch unsupported here */
      }
    }
    if (list.length) this.watchers.set(job.id, { close: () => list.forEach((w) => w.close()) });
  }

  startupRuns() {
    if (this.store.settings.paused) return;
    let delay = 8000;
    for (const job of this.store.jobs) {
      let due = job.runOnStart;
      const expr = scheduleToCron(job.schedule);
      if (!due && expr && job.catchUp && job.lastRun?.startedAt) {
        try {
          const next = new Cron(expr, { paused: true }).nextRun(new Date(job.lastRun.startedAt));
          due = !!next && next.getTime() < Date.now() - 120000;
        } catch {
          due = false;
        }
      }
      if (due) {
        const trigger = job.runOnStart ? 'startup' : 'catchup';
        setTimeout(() => this.enqueue(job.id, trigger), delay);
        delay += 4000;
      }
    }
  }

  async stopAll() {
    this.queue = [];
    await Promise.all([...this.active.keys()].map((id) => this.stop(id)));
  }
}
