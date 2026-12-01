import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

export const remoteName = (id) => `bm_${id}`;

const RULES = [
  [/host key mismatch/i, 'The server key changed. If you reinstalled the server, reset the key in the connection settings. Otherwise the server may have been replaced.'],
  [/unable to authenticate|permission denied \(publickey|530|login incorrect|incorrect password|authentication failed|401 unauthorized/i, 'The server rejected the login or password (or key).'],
  [/no supported methods remain/i, 'The server accepted none of the login methods. Check the password or key.'],
  [/ssh: no key found|failed to parse private key|bcrypt_pbkdf|passphrase/i, 'Could not read the private key. It must be OpenSSH (PEM). Convert a .ppk in PuTTYgen: Conversions → Export OpenSSH key.'],
  [/connection refused/i, 'The server refused the connection. Check the port and protocol.'],
  [/no such host|server misbehaving|name resolution/i, 'The server address was not found. Check the spelling.'],
  [/i\/o timeout|deadline exceeded|timed out|timeout/i, 'The server is not responding. Check the address, port and network.'],
  [/network is unreachable|no route to host/i, 'There is no route to the server.'],
  [/connection reset|broken pipe|EOF/i, 'The connection dropped. The server may be limiting connections.'],
  [/x509|certificate|tls: /i, 'The server certificate failed verification. If you trust the server, turn on “Do not verify the certificate”.'],
  [/not deleting files as there were IO errors/i, 'Files were copied, but extras were not deleted because of read or write errors. This is common on ExFAT disks over USB.'],
  [/march failed/i, 'Some folders could not be opened during the walk. They may have been renamed or deleted while copying, or the disk did not return the directory. What was already copied stays.'],
  [/directory not found|couldn't find directory|no such file|object not found|550/i, 'A folder or file was not found. The path may have changed during the copy.'],
  [/too many (connections|users)|421/i, 'The server limited the number of connections. Lower “Connections at once”.'],
  [/no space left|disk full|quota/i, 'The destination disk is full.'],
  [/access is denied|operation not permitted|permission denied/i, 'No permission to read or write that folder.'],
  [/max-delete|maxDelete|max delete/i, 'Stopped by the safety limit: more deletions than the setting allows.'],
  [/context canceled/i, 'Stopped.'],
];

export function humanizeError(raw) {
  const text = String(raw || '');
  for (const [re, msg] of RULES) if (re.test(text)) return msg;
  return text.replace(/^(NewFs|Failed to create file system for ".*?"): /, '') || 'Unknown error';
}

export function fingerprintOf(hostKeys) {
  const first = String(hostKeys || '').split(',')[0].trim();
  const [algo, b64] = first.split(/\s+/);
  if (!algo || !b64) return '';
  const digest = crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('base64').replace(/=+$/, '');
  const short = algo.replace(/^ssh-|^ecdsa-sha2-/, '').toUpperCase();
  return `${short} SHA256:${digest}`;
}

/** rclone parameters (plain secrets; rclone obscures them via opt.obscure). */
export function buildParams(conn, secret = {}, { pin = false } = {}) {
  const p = {};
  const port = conn.port ? String(conn.port) : '';
  if (conn.type === 'sftp') {
    Object.assign(p, { host: conn.host, user: conn.user || 'root' });
    if (port) p.port = port;
    if (conn.auth === 'key') {
      if (secret.keyPem) p.key_pem = secret.keyPem.trim().replace(/\r?\n/g, '\\n');
      else if (conn.keyFile) p.key_file = conn.keyFile;
      if (secret.keyPass) p.key_file_pass = secret.keyPass;
      if (secret.pass) p.pass = secret.pass;
    } else if (conn.auth === 'agent') {
      p.key_use_agent = 'true';
    } else if (secret.pass) {
      p.pass = secret.pass;
    }
    if (conn.verifyHost !== false) {
      if (conn.hostKeys) p.host_keys = conn.hostKeys;
      else if (pin) p.pin_host_key = 'true';
    }
    if (conn.insecureCipher) p.use_insecure_cipher = 'true';
    if (conn.disableHashcheck) p.disable_hashcheck = 'true';
    if (conn.shellType) p.shell_type = conn.shellType;
    if (conn.md5sumCommand) p.md5sum_command = conn.md5sumCommand;
    if (conn.sha1sumCommand) p.sha1sum_command = conn.sha1sumCommand;
    if (conn.concurrency) p.connections = String(conn.concurrency);
    if (conn.socksProxy) p.socks_proxy = conn.socksProxy;
    if (conn.setModtime === false) p.set_modtime = 'false';
  } else if (conn.type === 'ftp') {
    Object.assign(p, { host: conn.host, user: conn.user || 'anonymous' });
    if (port) p.port = port;
    if (secret.pass) p.pass = secret.pass;
    if (conn.tls === 'implicit') p.tls = 'true';
    if (conn.tls === 'explicit') p.explicit_tls = 'true';
    if (conn.skipCertCheck) p.no_check_certificate = 'true';
    if (conn.disableEpsv) p.disable_epsv = 'true';
    if (conn.disableMlsd) p.disable_mlsd = 'true';
    if (conn.disableUtf8) p.disable_utf8 = 'true';
    if (conn.forceListHidden) p.force_list_hidden = 'true';
    if (conn.writingMdtm) p.writing_mdtm = 'true';
    if (conn.concurrency) p.concurrency = String(conn.concurrency);
    if (conn.socksProxy) p.socks_proxy = conn.socksProxy;
  } else if (conn.type === 'webdav') {
    Object.assign(p, { url: conn.url, vendor: conn.vendor || 'other' });
    if (conn.user) p.user = conn.user;
    if (secret.pass) p.pass = secret.pass;
  }
  return p;
}

const TYPE = { sftp: 'sftp', ftp: 'ftp', webdav: 'webdav' };

export class Remotes {
  constructor(engine, store) {
    this.engine = engine;
    this.store = store;
    this.homePending = new Map();
  }

  async register(conn, secret, { name = remoteName(conn.id), pin = false } = {}) {
    try {
      await this.engine.rc('config/delete', { name });
    } catch {
      /* not registered yet */
    }
    await this.engine.rc('config/create', {
      name,
      type: TYPE[conn.type],
      parameters: buildParams(conn, secret, { pin }),
      opt: { nonInteractive: true, obscure: true },
    });
    return name;
  }

  async registerAll() {
    for (const c of this.store.connections) {
      const full = this.store.getConnection(c.id);
      try {
        await this.register(full, full.secret, { pin: true });
      } catch (err) {
        this.engine.pushLog(JSON.stringify({ level: 'error', msg: `register ${c.id}: ${err.message}` }));
      }
    }
    await this.engine.rc('fscache/clear').catch(() => {});
  }

  /** Drops the passwords from the running engine when the license stops allowing work. */
  async unregisterAll() {
    for (const c of this.store.connections) await this.engine.rc('config/delete', { name: remoteName(c.id) }).catch(() => {});
    await this.engine.rc('fscache/clear').catch(() => {});
  }

  async refresh(id) {
    const full = this.store.getConnection(id);
    if (!full) return;
    await this.register(full, full.secret, { pin: true });
    await this.engine.rc('fscache/clear').catch(() => {});
  }

  /** Persist host key / shell detection that rclone learned during a run. */
  async harvest(id) {
    const conn = this.store.getConnection(id);
    if (!conn || conn.type !== 'sftp') return;
    try {
      const cfg = await this.engine.rc('config/get', { name: remoteName(id) });
      const patch = {};
      if (cfg.host_keys && !conn.hostKeys && conn.verifyHost !== false) {
        patch.hostKeys = cfg.host_keys;
        patch.hostFingerprint = fingerprintOf(cfg.host_keys);
      }
      if (cfg.shell_type && !conn.shellType) patch.shellType = cfg.shell_type;
      if (cfg.md5sum_command && !conn.md5sumCommand) patch.md5sumCommand = cfg.md5sum_command;
      if (cfg.sha1sum_command && !conn.sha1sumCommand) patch.sha1sumCommand = cfg.sha1sum_command;
      if (Object.keys(patch).length) this.store.patchConnection(id, patch);
    } catch {
      /* nothing learned */
    }
  }

  /** Resolve a draft (unsaved form) or saved connection into conn + secret. */
  resolveDraft(draft) {
    const saved = draft.id ? this.store.getConnection(draft.id) : null;
    const { secret: draftSecret = {}, ...fields } = draft;
    const secret = { ...(saved?.secret || {}) };
    for (const k of ['pass', 'keyPem', 'keyPass']) if (draftSecret[k] !== undefined) secret[k] = draftSecret[k];
    const conn = { ...(saved || {}), ...fields };
    if (draft.repin) conn.hostKeys = '';
    return { conn, secret };
  }

  async test(draft) {
    const { conn, secret } = this.resolveDraft(draft);
    const name = `bm_test_${crypto.randomBytes(4).toString('hex')}`;
    const started = Date.now();
    try {
      await this.register(conn, secret, { name, pin: true });
      const path = draft.startPath || '';
      const list = await this.engine.rc('operations/list', { fs: `${name}:${path}`, remote: '', opt: { dirsOnly: true } }, { timeout: 45000 });
      const cfg = await this.engine.rc('config/get', { name }).catch(() => ({}));
      let about = null;
      try {
        about = await this.engine.rc('operations/about', { fs: `${name}:${path}` }, { timeout: 8000 });
      } catch {
        /* FTP and many SFTP hosts don't report space */
      }
      const hostKeys = cfg.host_keys || conn.hostKeys || '';
      return {
        ok: true,
        ms: Date.now() - started,
        dirs: (list.list || []).map((e) => e.Name).sort((a, b) => a.localeCompare(b)),
        about,
        hostKeys,
        fingerprint: fingerprintOf(hostKeys),
        detected: { shellType: cfg.shell_type || '', md5sumCommand: cfg.md5sum_command || '', sha1sumCommand: cfg.sha1sum_command || '' },
      };
    } catch (err) {
      return { ok: false, ms: Date.now() - started, error: humanizeError(err.message), raw: err.message };
    } finally {
      this.engine.rc('config/delete', { name }).catch(() => {});
    }
  }

  /**
   * Absolute path of the SFTP login directory ("/root", "/home/site").
   * rclone has no rc call for it, but logs it at DEBUG when it opens the remote,
   * so a short-lived rclone process is started with the config passed via env.
   */
  async homeDir(id) {
    const conn = this.store.getConnection(id);
    if (!conn || conn.type !== 'sftp') return '';
    if (conn.homeDir) return conn.homeDir;
    if (this.homePending.has(id)) return this.homePending.get(id);
    const job = this.probeHome(conn).finally(() => this.homePending.delete(id));
    this.homePending.set(id, job);
    return job;
  }

  async probeHome(conn) {
    const params = buildParams(conn, conn.secret || {});
    if (!params.host_keys && conn.verifyHost !== false) return '';
    const env = { ...process.env, RCLONE_CONFIG_BMHOME_TYPE: 'sftp' };
    for (const [k, v] of Object.entries(params)) {
      let value = v;
      if (k === 'pass' || k === 'key_file_pass') value = (await this.engine.rc('core/obscure', { clear: v })).obscured;
      env[`RCLONE_CONFIG_BMHOME_${k.toUpperCase()}`] = value;
    }
    const out = await new Promise((resolve) => {
      let text = '';
      const proc = spawn(this.engine.binPath, ['lsf', 'BMHOME:', '--max-depth', '1', '--dirs-only', '-vv', '--config', '', '--contimeout', '15s', '--low-level-retries', '1'], { env, windowsHide: true });
      const timer = setTimeout(() => proc.kill(), 25000);
      const collect = (d) => {
        text += d.toString();
        if (/root directory "/.test(text)) proc.kill();
      };
      proc.stdout.on('data', () => {});
      proc.stderr.on('data', collect);
      proc.on('close', () => {
        clearTimeout(timer);
        resolve(text);
      });
      proc.on('error', () => resolve(text));
    });
    const home = /root directory "([^"]+)"/.exec(out)?.[1] || '';
    if (home) this.store.patchConnection(conn.id, { homeDir: home });
    return home;
  }

  async browse({ connectionId, draft, path = '' }) {
    let fs;
    let tmp = '';
    if (connectionId) {
      fs = `${remoteName(connectionId)}:${path}`;
    } else {
      const { conn, secret } = this.resolveDraft(draft);
      tmp = `bm_tmp_${crypto.randomBytes(4).toString('hex')}`;
      await this.register(conn, secret, { name: tmp });
      fs = `${tmp}:${path}`;
    }
    try {
      const res = await this.engine.rc('operations/list', { fs, remote: '', opt: { dirsOnly: false } }, { timeout: 45000 });
      let home = '';
      if (connectionId) {
        await this.harvest(connectionId);
        home = await this.homeDir(connectionId).catch(() => '');
      }
      return {
        ok: true,
        home,
        entries: (res.list || [])
          .map((e) => ({ name: e.Name, dir: e.IsDir, size: e.Size, mtime: e.ModTime }))
          .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)),
      };
    } catch (err) {
      return { ok: false, error: humanizeError(err.message), raw: err.message };
    } finally {
      if (tmp) this.engine.rc('config/delete', { name: tmp }).catch(() => {});
    }
  }
}
