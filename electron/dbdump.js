import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Client } from 'ssh2';
import { humanizeError } from './remotes.js';

/**
 * Database dumps over SSH: the dump tool runs on the server next to the database,
 * output is gzipped there and streamed into `<dest>/<db>/<db>_<stamp>.sql.gz`.
 * Database passwords never appear in a command line: they go through stdin into
 * a 0600 temp file (MySQL) or an environment variable (PostgreSQL).
 */

const SYSTEM_DBS = { mysql: ['information_schema', 'performance_schema', 'sys'], postgres: [] };
const FOOTER = { mysql: /-- Dump completed/, postgres: /-- PostgreSQL database dump complete/ };
const DUMP_RE = /^(.+)_(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})\.sql\.gz$/;
const RSA_ALGOS = ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'];

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const safeName = (s) => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_') || '_';

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function weekKey(d) {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(monday);
}
function parseStamp(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

const DB_RULES = [
  [/BMERR:nodump|mysqldump: (command )?not found|pg_dump: (command )?not found|mariadb-dump: not found/i, 'The server has no dump program (mysqldump or pg_dump). Install the database client on the server.'],
  [/BMERR:nogzip/i, 'gzip is not installed on the server.'],
  [/sudo: .*password is required|sudo: a terminal is required/i, 'sudo on the server asks for a password. Log in as root, or allow passwordless sudo for this user.'],
  [/sudo: unknown user|su: user .* does not exist|unknown user/i, 'That system user does not exist on the server.'],
  [/access denied for user|password authentication failed|peer authentication failed|ident authentication failed|no password supplied|fe_sendauth/i, 'The database rejected the login or password.'],
  [/unknown database|database ".*" does not exist/i, 'That database is not on the server.'],
  [/can't connect to (local )?mysql server|could not connect to server|connection to server .* failed|error 2002|error 2003/i, 'The database server is not responding. Check the database address and port (empty usually means the local socket).'],
  [/couldn't execute|permission denied for|insufficient privilege|access denied; you need/i, 'The database user cannot read every table.'],
  [/All configured authentication methods failed/i, 'The server rejected the login or password (or key).'],
  [/ENOTFOUND|EAI_AGAIN/i, 'The server address was not found. Check the spelling.'],
  [/ECONNREFUSED/i, 'The server refused the connection. Check the SSH port.'],
  [/Cannot find module|poly1305|sshcrypto/i, 'Could not start the SSH crypto inside the app. Update Backup Master.'],
  [/Timed out while waiting for handshake|client-timeout/i, 'SSH did not answer in time. File copies can still work: allow Backup Master in the Windows firewall and check that SSH is on port 22.'],
  [/host key mismatch/i, 'The server key does not match the one saved on the first connection. Confirm the key again in the connection settings.'],
  [/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i, 'The server is not responding. Check the address, port and network.'],
  [/ENOSPC/i, 'The destination disk is full.'],
];

export function humanizeDbError(raw) {
  const text = String(raw || '');
  for (const [re, msg] of DB_RULES) if (re.test(text)) return msg;
  const line = text
    .split('\n')
    .map((s) => s.trim())
    .find((s) => s && !s.startsWith('BMEXIT') && !s.startsWith('at ') && !/[\\/](?:app\.asar|node_modules)[\\/]/.test(s));
  return line ? humanizeError(line) : 'Unknown error';
}

// ---------------------------------------------------------------- ssh
function keyAlgo(blob) {
  const n = blob.readUInt32BE(0);
  return blob.subarray(4, 4 + n).toString();
}

/** Same host-key policy as the rclone SFTP remote: pinned keys must match, first contact pins. */
export function sshConnect(conn, secret = {}, { onHostKey, timeout = 30000 } = {}) {
  const host = String(conn?.host || '').trim();
  if (!host) return Promise.reject(new Error('The connection has no server address'));
  const stored = String(conn.hostKeys || '')
    .split(',')
    .map((s) => s.trim().split(/\s+/))
    .filter((p) => p.length >= 2);
  const cfg = {
    host,
    port: Number(conn.port) || 22,
    username: conn.user || 'root',
    readyTimeout: timeout,
    keepaliveInterval: 15000,
    keepaliveCountMax: 4,
    // A hanging IPv6 route looks like a handshake timeout. rclone already reached this host.
    forceIPv4: !host.includes(':'),
  };
  if (conn.verifyHost !== false && stored.length) {
    const algos = [...new Set(stored.flatMap(([algo]) => (algo === 'ssh-rsa' ? RSA_ALGOS : [algo])))];
    cfg.algorithms = { serverHostKey: algos };
  }
  let mismatch = false;
  cfg.hostVerifier = (blob) => {
    if (conn.verifyHost === false) return true;
    const b64 = blob.toString('base64');
    if (stored.length) {
      if (stored.some(([, k]) => k === b64)) return true;
      mismatch = true;
      return false;
    }
    onHostKey?.(`${keyAlgo(blob)} ${b64}`);
    return true;
  };
  if (conn.auth === 'key') {
    cfg.privateKey = secret.keyPem || (conn.keyFile ? fs.readFileSync(conn.keyFile, 'utf8') : undefined);
    if (secret.keyPass) cfg.passphrase = secret.keyPass;
    if (secret.pass) cfg.password = secret.pass;
  } else if (conn.auth === 'agent') {
    cfg.agent = process.platform === 'win32' ? 'pageant' : process.env.SSH_AUTH_SOCK;
  } else {
    cfg.password = secret.pass || '';
    cfg.tryKeyboard = true;
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const client = new Client();
    // ssh2 emits a second error when the handshake timer destroys the socket.
    // `once` would miss it, and Electron shows that as a crash of the whole program.
    client.on('error', (err) => finish(reject, mismatch ? new Error('host key mismatch') : err));
    client.on('keyboard-interactive', (_n, _i, _l, prompts, done) => done(prompts.map(() => secret.pass || '')));
    client.once('ready', () => finish(resolve, client));
    client.once('close', () => finish(reject, new Error(mismatch ? 'host key mismatch' : 'The SSH connection closed before login')));
    try {
      client.connect(cfg);
    } catch (err) {
      finish(reject, err);
    }
  });
}

function exec(client, command, { input = '', timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stderr = '';
      let stdout = '';
      const timer = setTimeout(() => {
        stream.close();
        reject(new Error('timed out'));
      }, timeout);
      stream.stderr.on('data', (d) => (stderr = (stderr + d.toString()).slice(-16000)));
      let code = -1;
      stream.on('data', (d) => (stdout += d.toString()));
      stream.on('exit', (c) => (code = c ?? -1));
      stream.on('close', () => {
        clearTimeout(timer);
        resolve({ code, stderr, stdout });
      });
      stream.end(input);
    });
  });
}

// ---------------------------------------------------------------- scripts
/** Runs `script` with sh, optionally as another system user (sudo, or su when sudo is absent). */
function wrap(db, script) {
  if (!db.osUser) return `sh -c ${q(script)}`;
  const u = q(db.osUser);
  const outer = `S=${q(script)}; if command -v sudo >/dev/null 2>&1; then exec sudo -n -u ${u} -H sh -c "$S"; else exec su -s /bin/sh ${u} -c "$S"; fi`;
  return `sh -c ${q(outer)}`;
}

function mysqlDefaults(db, pass) {
  // Quotes are required so '#' in a password is not treated as a comment.
  // MariaDB strips them when the file is the only one read (--defaults-file).
  const esc = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const lines = ['[client]'];
  if (db.user) lines.push(`user=${esc(db.user)}`);
  if (pass) lines.push(`password=${esc(pass)}`);
  if (db.host) lines.push(`host=${esc(db.host)}`);
  if (db.port) lines.push(`port=${Number(db.port) || 3306}`);
  lines.push('default-character-set=utf8mb4');
  return `${lines.join('\n')}\n`;
}

// ~/.my.cnf (the panel password of the SSH user, usually root) is read AFTER
// --defaults-extra-file and replaces the password typed in the program.
// Explicit login or password must be the only file. An empty form still
// falls through to the panel file.
function mysqlFileFlag(db, pass) {
  return db.user || pass ? '--defaults-file' : '--defaults-extra-file';
}

const MYSQL_PRELUDE = [
  'umask 077',
  'F=$(mktemp 2>/dev/null) || F=/tmp/bm-my-$$.cnf',
  `trap 'rm -f "$F"' EXIT HUP INT TERM`,
  'cat > "$F"',
].join('\n');

const PG_PRELUDE = ['IFS= read -r PGPASSWORD || true', 'if [ -n "$PGPASSWORD" ]; then export PGPASSWORD; else unset PGPASSWORD; fi'].join('\n');

function pgConnArgs(db) {
  const a = ['-w'];
  if (db.host) a.push('-h', q(db.host));
  if (db.port) a.push('-p', String(Number(db.port) || 5432));
  if (db.user) a.push('-U', q(db.user));
  return a.join(' ');
}

function listScript(db, pass) {
  if (db.engine === 'postgres') {
    const sql = `SELECT datname, CASE WHEN has_database_privilege(datname, 'CONNECT') THEN pg_database_size(datname) END FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY 1`;
    return `${PG_PRELUDE}\npsql -X -At -F '\t' -v ON_ERROR_STOP=1 ${pgConnArgs(db)} -d ${q(db.maintDb || 'postgres')} -c 'SHOW server_version' -c ${q(sql)}`;
  }
  const sql = 'SELECT VERSION(); SELECT s.schema_name, COALESCE(SUM(t.data_length + t.index_length), 0) FROM information_schema.schemata s LEFT JOIN information_schema.tables t ON t.table_schema = s.schema_name GROUP BY s.schema_name ORDER BY 1';
  return `${MYSQL_PRELUDE}\nCLI=$(command -v mysql || command -v mariadb) || { echo BMERR:nodump >&2; exit 97; }\n"$CLI" ${mysqlFileFlag(db, pass)}="$F" -N -B -e ${q(sql)}`;
}

function dumpScript(db, name, pass) {
  const gz = 'command -v gzip >/dev/null 2>&1 || { echo BMERR:nogzip >&2; exit 98; }';
  if (db.engine === 'postgres') {
    return `${PG_PRELUDE}\n${gz}\ncommand -v pg_dump >/dev/null 2>&1 || { echo BMERR:nodump >&2; exit 97; }\n( pg_dump -Fp ${pgConnArgs(db)} -d ${q(name)}; echo "BMEXIT:$?" >&2 ) | gzip -c -6`;
  }
  const flags = '--single-transaction --quick --routines --triggers --hex-blob --no-tablespaces --default-character-set=utf8mb4';
  return `${MYSQL_PRELUDE}\n${gz}\nDUMP=$(command -v mysqldump || command -v mariadb-dump) || { echo BMERR:nodump >&2; exit 97; }\n( "$DUMP" ${mysqlFileFlag(db, pass)}="$F" ${flags} --databases ${q(name)}; echo "BMEXIT:$?" >&2 ) | gzip -c -6`;
}

const stdinFor = (db, pass) => (db.engine === 'postgres' ? `${pass || ''}\n` : mysqlDefaults(db, pass));

// ---------------------------------------------------------------- probe
async function listOn(client, db, pass) {
  const r = await exec(client, wrap(db, listScript(db, pass)), { input: stdinFor(db, pass) });
  if (r.code !== 0) throw new Error(r.stderr || `exit ${r.code}`);
  const [version = '', ...rows] = r.stdout.split('\n').filter(Boolean);
  const hidden = SYSTEM_DBS[db.engine] || [];
  const databases = rows
    .map((l) => l.split('\t'))
    .filter(([name]) => name && !hidden.includes(name))
    .map(([name, size]) => ({ name, size: size && size !== '\\N' && size !== 'NULL' ? Number(size) : null }));
  return { version, databases };
}

/** Connection + credentials check; also the database list for the picker. */
export async function probe({ conn, secret, db, pass, onHostKey }) {
  const started = Date.now();
  let client;
  try {
    client = await sshConnect(conn, secret, { onHostKey });
    const res = await listOn(client, db, pass);
    return { ok: true, ms: Date.now() - started, ...res };
  } catch (err) {
    return { ok: false, ms: Date.now() - started, error: humanizeDbError(err.message), raw: String(err.message).slice(-2000) };
  } finally {
    try {
      client?.end();
    } catch {
      /* already closed */
    }
  }
}

// ---------------------------------------------------------------- dump
function dumpOne(client, db, pass, name, file, { signal, onBytes }) {
  const part = `${file}.part`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const out = fs.createWriteStream(part, { mode: 0o600 });
  const gunzip = zlib.createGunzip();
  let packed = 0;
  let raw = 0;
  let tail = '';
  let gzError = null;
  gunzip.on('data', (d) => {
    raw += d.length;
    tail = (tail + d.subarray(-512).toString('utf8')).slice(-512);
    onBytes(packed, raw);
  });
  let gzDone = false;
  const gzSettled = new Promise((r) => {
    gunzip.once('end', () => r((gzDone = true)));
    gunzip.once('error', (err) => r((gzError = err)));
  });
  const outClosed = new Promise((r) => out.once('close', r));
  const within = (p, ms) => {
    let timer;
    return Promise.race([p, new Promise((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));
  };
  return new Promise((resolve) => {
    let outError = null;
    out.on('error', (err) => (outError = err));
    const finish = async (res) => {
      if (!out.writableEnded) out.end();
      if (!gunzip.writableEnded) gunzip.end();
      await within(outClosed, 15000);
      await within(gzSettled, 15000);
      if (!gzDone && !gzError) gzError = new Error('the stream did not finish');
      const exitMark = /BMEXIT:(\d+)/.exec(res.stderr || '');
      const dumpCode = exitMark ? Number(exitMark[1]) : -1;
      let error = '';
      if (signal?.aborted) error = 'context canceled';
      else if (outError) error = outError.message;
      else if (res.code !== 0) error = res.stderr || `exit ${res.code}`;
      else if (dumpCode !== 0) error = res.stderr || `dump exit ${dumpCode}`;
      else if (gzError) error = `Broken stream: ${gzError.message}`;
      else if (!FOOTER[db.engine].test(tail)) error = res.stderr || 'The dump stopped early: the completion mark is missing';
      if (error) {
        fs.rmSync(part, { force: true });
        return resolve({ ok: false, error, bytes: packed, rawBytes: raw });
      }
      fs.renameSync(part, file);
      resolve({ ok: true, error: '', bytes: packed, rawBytes: raw, warnings: (res.stderr || '').replace(/BMEXIT:\d+\s*/g, '').trim() });
    };
    client.exec(wrap(db, dumpScript(db, name, pass)), (err, stream) => {
      if (err) return finish({ code: -1, stderr: err.message });
      let stderr = '';
      const onAbort = () => stream.close();
      signal?.addEventListener('abort', onAbort, { once: true });
      stream.stderr.on('data', (d) => (stderr = (stderr + d.toString()).slice(-16000)));
      stream.on('data', (d) => {
        packed += d.length;
        onBytes(packed, raw);
      });
      let code = -1;
      stream.pipe(out);
      stream.pipe(gunzip);
      stream.on('exit', (c) => (code = c ?? -1));
      stream.on('close', () => {
        signal?.removeEventListener('abort', onAbort);
        finish({ code, stderr });
      });
      stream.end(stdinFor(db, pass));
    });
  });
}

/**
 * Dumps every selected database one by one. Returns per-database results;
 * an SSH failure before any dump becomes `error`.
 */
export async function runDumps({ job, conn, secret, pass, stamp, signal, onProgress, onHostKey }) {
  const db = job.db || {};
  const results = [];
  let client;
  const progress = { total: 0, done: 0, current: '', estimate: 0, packed: 0, raw: 0, startedAt: Date.now(), sumPacked: 0 };
  const emit = () => onProgress?.({ ...progress });
  try {
    client = await sshConnect(conn, secret, { onHostKey });
    if (signal?.aborted) return { results, error: 'context canceled' };
    const listed = await listOn(client, db, pass);
    const sizes = new Map(listed.databases.map((d) => [d.name, d.size]));
    const exclude = new Set(db.exclude || []);
    const wanted = (db.databases || []).length ? db.databases : listed.databases.map((d) => d.name).filter((n) => !exclude.has(n));
    if (!wanted.length) return { results, error: 'The server has no databases to copy' };
    progress.total = wanted.length;
    emit();
    for (const name of wanted) {
      if (signal?.aborted) break;
      if (!sizes.has(name)) {
        results.push({ db: name, ok: false, error: 'That database is not on the server.', bytes: 0, rawBytes: 0 });
        continue;
      }
      const dir = safeName(name);
      const file = path.join(job.localPath, dir, `${dir}_${stamp}.sql.gz`);
      Object.assign(progress, { current: name, estimate: sizes.get(name) || 0, packed: 0, raw: 0 });
      emit();
      const r = await dumpOne(client, db, pass, name, file, {
        signal,
        onBytes: (packed, raw) => {
          progress.packed = packed;
          progress.raw = raw;
          emit();
        },
      });
      progress.done += 1;
      progress.sumPacked += r.bytes;
      results.push({ db: name, file: r.ok ? file : '', ...r, error: r.ok ? '' : humanizeDbError(r.error), rawError: r.ok ? '' : String(r.error).slice(-2000) });
    }
    return { results, error: signal?.aborted ? 'context canceled' : '' };
  } catch (err) {
    return { results, error: humanizeDbError(err.message), rawError: String(err.message).slice(-2000) };
  } finally {
    try {
      client?.end();
    } catch {
      /* already closed */
    }
  }
}

// ---------------------------------------------------------------- files on disk
export function listDumps(dest) {
  if (!dest || !fs.existsSync(dest)) return [];
  const out = [];
  for (const dir of fs.readdirSync(dest, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const full = path.join(dest, dir.name);
    const files = [];
    for (const f of fs.readdirSync(full)) {
      const m = DUMP_RE.exec(f);
      const at = m && parseStamp(m[2]);
      if (!at) continue;
      const st = fs.statSync(path.join(full, f));
      files.push({ name: f, path: path.join(full, f), at: at.toISOString(), size: st.size });
    }
    if (files.length) out.push({ db: dir.name, files: files.sort((a, b) => b.at.localeCompare(a.at)) });
  }
  return out.sort((a, b) => a.db.localeCompare(b.db));
}

/**
 * Grid retention per database folder: everything for `hours`, then the newest dump
 * of each day for `days`, then the newest of each week for `weeks`. The latest dump
 * always stays. All zeros keeps everything.
 */
export function pruneDumps(dest, keep = {}, now = Date.now()) {
  const hours = Number(keep.hours) || 0;
  const days = Number(keep.days) || 0;
  const weeks = Number(keep.weeks) || 0;
  let removed = 0;
  if (!dest || !fs.existsSync(dest)) return removed;
  for (const group of listDumps(dest)) {
    const dir = path.join(dest, group.db);
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.part')) continue;
      const p = path.join(dir, f);
      if (now - fs.statSync(p).mtimeMs > 6 * 3600000) fs.rmSync(p, { force: true });
    }
    if (!hours && !days && !weeks) continue;
    const dayTaken = new Set();
    const weekTaken = new Set();
    group.files.forEach((f, i) => {
      const at = new Date(f.at);
      const age = now - at.getTime();
      let keepIt = i === 0 || age <= hours * 3600000;
      if (!keepIt && age <= (hours * 3600000 + days * 86400000) && !dayTaken.has(dayKey(at))) keepIt = true;
      if (!keepIt && age <= (hours * 3600000 + days * 86400000 + weeks * 7 * 86400000) && !weekTaken.has(weekKey(at))) keepIt = true;
      if (keepIt) {
        dayTaken.add(dayKey(at));
        weekTaken.add(weekKey(at));
      } else {
        fs.rmSync(f.path, { force: true });
        removed += 1;
      }
    });
  }
  return removed;
}
