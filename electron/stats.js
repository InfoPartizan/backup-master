import fs from 'node:fs';

const CACHE_MS = 45000;
const SNAPSHOTS_MEASURED = 40;
const SIZE_MS = 12000;

/**
 * Aggregates everything the statistics page needs. Disk sizes come from rclone
 * (operations/size). That walk is skipped while a job is running and otherwise
 * hard-capped, so the page never sits on “counting…” forever.
 */
export class Stats {
  constructor({ store, engine, runner }) {
    this.store = store;
    this.engine = engine;
    this.runner = runner;
    this.cache = null;
    this.pending = null;
  }

  async get({ force = false } = {}) {
    const sig = this.signature();
    if (!force && this.cache && this.cache.sig === sig && Date.now() - this.cache.at < CACHE_MS) return this.cache.data;
    if (this.pending) return this.pending;
    this.pending = this.collect()
      .then((data) => {
        this.cache = { at: Date.now(), sig, data };
        return data;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  /** Changes whenever a job is added/removed or a run is recorded. */
  signature() {
    return this.store.jobs.map((j) => `${j.id}:${this.store.history(j.id)[0]?.id || ''}`).join('|');
  }

  busy() {
    return this.runner?.active?.size > 0;
  }

  size(p) {
    if (!p || !fs.existsSync(p)) return Promise.resolve(null);
    return Promise.race([
      this.engine.rc('operations/size', { fs: p }, { timeout: SIZE_MS }).then((r) => ({ bytes: r.bytes || 0, files: r.count || 0 })),
      new Promise((resolve) => setTimeout(() => resolve(null), SIZE_MS)),
    ]).catch(() => null);
  }

  async collect() {
    this.store.backfillLedger();
    const skipSizes = this.busy();
    const jobs = [];
    for (const job of this.store.jobs) {
      const runs = this.store.history(job.id).map(({ items, rawError, ...r }) => r);
      const local = skipSizes || job.direction === 'upload' ? null : await this.size(job.localPath);
      const snaps = skipSizes ? [] : this.runner.versionsList(job);
      const versions = [];
      for (const [i, s] of snaps.entries()) {
        const sz = i < SNAPSHOTS_MEASURED ? await this.size(s.path) : null;
        versions.push({ name: s.name, at: s.at, bytes: sz?.bytes ?? null, files: sz?.files ?? null });
      }
      const versionsBytes = versions.reduce((a, v) => a + (v.bytes || 0), 0);
      const last = runs[0];
      const fallback =
        !local && last?.destBytes != null
          ? {
              bytes: last.destBytes || 0,
              files: last.destFiles || 0,
              versionsBytes: last.versionsBytes || 0,
              dataBytes: Math.max(0, (last.destBytes || 0) - (last.versionsBytes || 0)),
            }
          : null;
      jobs.push({
        id: job.id,
        name: job.name,
        group: job.group || '',
        direction: job.direction,
        connectionId: job.connectionId,
        localPath: job.localPath,
        remotePath: job.remotePath,
        paused: !!job.paused,
        link: job.link && !job.link.ok ? { ok: false, at: job.link.at, side: job.link.side, error: job.link.error } : null,
        versionsEnabled: !!job.versions?.enabled,
        keepDays: job.versions?.keepDays ?? 0,
        local: local
          ? { bytes: local.bytes, files: local.files, versionsBytes, dataBytes: Math.max(0, local.bytes - versionsBytes) }
          : fallback,
        versions,
        runs,
      });
    }
    return { at: Date.now(), jobs, ledger: this.store.ledger, sizesPending: skipSizes };
  }
}
