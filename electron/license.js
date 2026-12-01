import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { SITE_URL } from './license-key.js';

/**
 * Community edition: no account, no license server, no device binding.
 * A local key only encrypts saved server passwords on this computer.
 */
export class License extends EventEmitter {
  constructor({ dir }) {
    super();
    this.file = path.join(dir, 'community.key');
    this.key = readKey(this.file);
    this.busy = false;
    this.offline = false;
    this.lastError = '';
  }

  entitled() {
    return true;
  }

  vaultKey() {
    return this.key;
  }

  public() {
    return {
      status: 'active',
      email: '',
      message: '',
      offline: false,
      busy: this.busy,
      planId: 'community',
      planName: 'Community',
      seats: 0,
      trial: false,
      until: 0,
      offlineUntil: 0,
      daysLeft: 0,
      lastSync: 0,
      deviceName: '',
      account: null,
      site: SITE_URL,
    };
  }

  changed() {
    this.emit('changed');
  }

  async start() {}

  async requestCode() {
    return {};
  }

  async verify() {
    return this.public();
  }

  async activate() {
    return this.public();
  }

  async sync() {
    return this.public();
  }

  async refreshAccount() {}

  async unbind() {
    return this.public();
  }

  async release() {
    return this.public();
  }

  async logout() {
    return this.public();
  }

  async plans() {
    return { plans: [] };
  }

  async pay() {
    return { url: `${SITE_URL}/download/`, number: '' };
  }

  async payStatus() {
    return this.public();
  }
}

function readKey(file) {
  try {
    const buf = fs.readFileSync(file);
    if (buf.length === 32) return buf;
  } catch {
    /* first launch */
  }
  const buf = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* windows */
  }
  return buf;
}
