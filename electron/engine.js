import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const LOG_LIMIT = 3000;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export class RcError extends Error {
  constructor(message, { method, status } = {}) {
    super(message);
    this.method = method;
    this.status = status;
  }
}

/**
 * Owns the rclone `rcd` process. Config is in-memory only (`--config ""`),
 * so remotes are re-registered by the caller on every `ready` event.
 */
export class Engine extends EventEmitter {
  constructor({ binPath, cacheDir }) {
    super();
    this.binPath = binPath;
    this.cacheDir = cacheDir;
    this.proc = null;
    this.base = '';
    this.auth = '';
    this.state = 'stopped';
    this.version = '';
    this.logs = [];
    this.restarts = 0;
    this.stopping = false;
    this.lastError = '';
  }

  async start() {
    if (!fs.existsSync(this.binPath)) {
      this.setState('missing', `rclone engine was not found: ${this.binPath}`);
      return;
    }
    this.stopping = false;
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const port = await freePort();
    const user = 'bm';
    const pass = crypto.randomBytes(24).toString('hex');
    this.base = `http://127.0.0.1:${port}`;
    this.auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    this.setState('starting');

    const args = [
      'rcd',
      '--rc-addr', `127.0.0.1:${port}`,
      '--config', '',
      '--cache-dir', this.cacheDir,
      '--log-level', 'INFO',
      '--use-json-log',
      '--rc-job-expire-duration', '6h',
      '--max-stats-groups', '200',
    ];
    const env = { ...process.env, RCLONE_RC_USER: user, RCLONE_RC_PASS: pass };
    delete env.RCLONE_CONFIG;
    const proc = spawn(this.binPath, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;

    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) this.pushLog(line);
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', (err) => this.setState('error', err.message));
    proc.on('exit', (code, signal) => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (this.stopping) {
        this.setState('stopped');
        return;
      }
      this.setState('error', `Engine stopped (code ${code ?? signal})`);
      if (this.restarts < 8) {
        this.restarts += 1;
        setTimeout(() => this.start().catch(() => {}), Math.min(1000 * 2 ** this.restarts, 30000));
      }
    });

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (this.proc !== proc) return;
      try {
        const v = await this.rc('core/version', {}, { timeout: 1500 });
        this.version = v.version;
        this.restarts = 0;
        this.setState('ready');
        this.emit('ready');
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    this.setState('error', 'The engine did not answer within 15 seconds');
  }

  pushLog(line) {
    let entry;
    try {
      const j = JSON.parse(line);
      entry = {
        t: j.time || new Date().toISOString(),
        level: j.level || 'info',
        msg: j.msg || '',
        object: typeof j.object === 'string' ? j.object : '',
      };
    } catch {
      entry = { t: new Date().toISOString(), level: 'info', msg: line, object: '' };
    }
    this.logs.push(entry);
    if (this.logs.length > LOG_LIMIT) this.logs.splice(0, this.logs.length - LOG_LIMIT);
    this.emit('log', entry);
  }

  setState(state, error = '') {
    this.state = state;
    this.lastError = error;
    this.emit('state', { state, error });
  }

  async rc(method, params = {}, { timeout = 0 } = {}) {
    if (!this.base) throw new RcError('The engine is not running yet', { method });
    const ctrl = new AbortController();
    const timer = timeout ? setTimeout(() => ctrl.abort(), timeout) : null;
    try {
      const res = await fetch(`${this.base}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: this.auth },
        body: JSON.stringify(params),
        signal: ctrl.signal,
      });
      const text = await res.text();
      let body = {};
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        body = { error: text };
      }
      // A 200 body may carry `error` legitimately (job/status of a failed job).
      if (!res.ok) throw new RcError(body.error || `HTTP ${res.status}`, { method, status: res.status });
      return body;
    } catch (err) {
      if (err.name === 'AbortError') throw new RcError('Timed out', { method });
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async stop() {
    this.stopping = true;
    const proc = this.proc;
    if (!proc) return;
    try {
      await this.rc('core/quit', {}, { timeout: 1500 });
    } catch {
      /* fall through to kill */
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* already gone */
        }
        resolve();
      }, 2000);
      proc.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

export function resolveRcloneBinary({ isPackaged, appRoot, resourcesPath }) {
  const key = `${process.platform}-${process.arch}`;
  const exe = process.platform === 'win32' ? 'rclone.exe' : 'rclone';
  return isPackaged
    ? path.join(resourcesPath, 'rclone', key, exe)
    : path.join(appRoot, 'vendor', 'rclone', key, exe);
}
