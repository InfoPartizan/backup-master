import fs from 'node:fs';
import path from 'node:path';
import { LOCAL } from './store.js';

/** A failed reach of the disk or the server, as opposed to a single file that did not copy. */
const LINK_RE =
  /timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|connection lost|socket hang up|keepalive|connection refused|no such host|network is unreachable|no route to host|i\/o timeout|deadline exceeded|directory not found|couldn't find directory|no such file or directory|object not found|unable to authenticate|authentication failed|login incorrect|connection reset|broken pipe|no route to host/i;

export function isLinkFailure(raw) {
  return LINK_RE.test(String(raw || ''));
}

/**
 * The volume that holds `absPath` is gone (unplugged disk).
 * A missing folder on a mounted disk is not an error: the first copy may still create it.
 */
export function diskProblem(absPath) {
  if (!absPath || !path.isAbsolute(absPath)) return '';
  try {
    if (fs.existsSync(absPath)) return '';
  } catch {
    return `Could not read the folder: ${absPath}`;
  }
  let cur = path.resolve(absPath);
  let firstMissing = cur;
  while (true) {
    let exists = false;
    try {
      exists = fs.existsSync(cur);
    } catch {
      return `Could not read the disk: ${absPath}`;
    }
    if (exists) break;
    const parent = path.dirname(cur);
    if (parent === cur) {
      const root = path.parse(absPath).root || cur;
      return `Disk ${root} is disconnected. Plug it back in. Files already copied stay where they are.`;
    }
    firstMissing = cur;
    cur = parent;
  }
  const parent = path.dirname(firstMissing);
  const name = path.basename(firstMissing);
  const volume =
    parent === '/Volumes' ||
    parent === '/mnt' ||
    parent === '/media' ||
    /^\/run\/media\/[^/]+$/.test(parent) ||
    /^\/media\/[^/]+$/.test(parent);
  if (!volume) return '';
  return `Disk “${name}” is disconnected. Plug it back in. Files already copied stay where they are.`;
}

/** Local folders this job reads or writes. `save` is where the copy lands. */
export function localSides(job) {
  if (!job) return [];
  const local = job.connectionId === LOCAL;
  if (job.kind === 'db') return job.localPath ? [{ path: job.localPath, role: 'save' }] : [];
  if (local) {
    const save = job.direction === 'upload' ? job.remotePath : job.localPath;
    const source = job.direction === 'upload' ? job.localPath : job.remotePath;
    const sides = [];
    if (save) sides.push({ path: save, role: 'save' });
    if (source && path.resolve(source) !== path.resolve(save || '')) sides.push({ path: source, role: 'source' });
    return sides;
  }
  if (!job.localPath) return [];
  return [{ path: job.localPath, role: job.direction === 'upload' ? 'source' : 'save' }];
}

/** First unplugged disk for this job, or an empty string. */
export function diskIssue(job) {
  for (const side of localSides(job)) {
    const msg = diskProblem(side.path);
    if (!msg) continue;
    return side.role === 'source' ? msg.replace(/^Disk/, 'Source disk') : msg;
  }
  return '';
}
