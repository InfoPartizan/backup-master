// rclone applies --bwlimit to the whole process, so per-job and time-of-day
// limits are folded into one effective rate and pushed via core/bwlimit.

const UNIT = { b: 1 / 1024, k: 1, m: 1024, g: 1024 * 1024, t: 1024 * 1024 * 1024 };

/** "5M" -> KiB/s; "off"/"" -> Infinity; null if unparseable. */
function parseRate(s) {
  const v = String(s || '').trim().toLowerCase();
  if (!v || v === 'off' || v === '0') return Infinity;
  const m = /^(\d+(?:[.,]\d+)?)\s*([bkmgt])?i?b?$/.exec(v);
  if (!m) return null;
  return parseFloat(m[1].replace(',', '.')) * UNIT[m[2] || 'k'];
}

/** "1M:5M" -> { tx, rx } in KiB/s. */
function parsePair(s) {
  const [a, b] = String(s).split(':');
  const tx = parseRate(a);
  const rx = b === undefined ? tx : parseRate(b);
  if (tx === null || rx === null) return null;
  return { tx, rx };
}

/** Plain value or timetable "08:00,1M 23:00,off" -> current { tx, rx }. */
export function currentRate(spec, now = new Date()) {
  const s = String(spec || '').trim();
  if (!s) return { tx: Infinity, rx: Infinity };
  if (!s.includes(',')) return parsePair(s) || { tx: Infinity, rx: Infinity };
  const minutes = now.getHours() * 60 + now.getMinutes();
  const slots = s
    .split(/\s+/)
    .map((part) => {
      const [time, rate] = part.split(',');
      const [h, m] = (time || '').split(':').map(Number);
      return { at: (h || 0) * 60 + (m || 0), rate: parsePair(rate || 'off') };
    })
    .filter((x) => x.rate)
    .sort((a, b) => a.at - b.at);
  if (!slots.length) return { tx: Infinity, rx: Infinity };
  const active = [...slots].reverse().find((x) => x.at <= minutes) || slots[slots.length - 1];
  return active.rate;
}

const fmt = (kib) => (kib === Infinity ? 'off' : `${Math.max(1, Math.floor(kib))}k`);

export function effectiveRate(globalSpec, jobSpecs) {
  let { tx, rx } = currentRate(globalSpec);
  for (const spec of jobSpecs) {
    const r = currentRate(spec);
    tx = Math.min(tx, r.tx);
    rx = Math.min(rx, r.rx);
  }
  if (tx === Infinity && rx === Infinity) return 'off';
  return tx === rx ? fmt(tx) : `${fmt(tx)}:${fmt(rx)}`;
}

export function isValidRate(spec) {
  const s = String(spec || '').trim();
  if (!s) return true;
  if (!s.includes(',')) return parsePair(s) !== null;
  return s.split(/\s+/).every((part) => /^\d{1,2}:\d{2},/.test(part) && parsePair(part.split(',')[1]) !== null);
}
