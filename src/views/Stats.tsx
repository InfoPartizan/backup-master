import { t as tr } from '../lib/i18n';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AppState, Run, RunStatus, StatsData, StatsJob } from '../lib/types';
import { ago, bytes, duration, plural, speed, when } from '../lib/format';
import { cx, Dot, IconButton, Segmented, Spinner } from '../components/ui';
import { IAlert, IBolt, ICheck, IClock, IDisk, IDown, IFile, IHistory, ILayers, IRefresh } from '../components/icons';

const DAY = 86400000;
const PALETTE = ['var(--accent)', '#2f9c8f', '#5b74d6', '#c99a1e', '#a65aa0', '#4f9a55', '#d07a3f', '#6f8796', '#c2577a', '#3f8fc4'];
const goneTone = () => ({ key: '__gone', label: tr("Удалённые задания"), color: 'var(--line-2)' });
const statusTone = (): Record<RunStatus, { label: string; color: string }> => ({
  ok: { label: tr("Успешно"), color: 'var(--ok)' },
  warn: { label: tr("С замечаниями"), color: 'var(--warn)' },
  error: { label: tr("С ошибкой"), color: 'var(--err)' },
  stopped: { label: tr("Остановлено"), color: 'var(--line-2)' },
});
const triggerTone = (): Record<Run['trigger'], { label: string; color: string }> => ({
  schedule: { label: tr("По расписанию"), color: 'var(--accent)' },
  manual: { label: tr("Вручную"), color: '#5b74d6' },
  change: { label: tr("По изменениям"), color: '#2f9c8f' },
  startup: { label: tr("При запуске"), color: '#c99a1e' },
  catchup: { label: tr("Догоняющие"), color: '#a65aa0' },
});
const months = () => [tr("янв"), tr("фев"), tr("мар"), tr("апр"), tr("мая"), tr("июн"), tr("июл"), tr("авг"), tr("сен"), tr("окт"), tr("ноя"), tr("дек")];
const weekdays = () => [tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")];
const weekdaysLong = () => [tr("воскресенье"), tr("понедельник"), tr("вторник"), tr("среда"), tr("четверг"), tr("пятница"), tr("суббота")];

type Period = '7' | '30' | '90' | '365';
type Tone = { key: string; label: string; color: string };
type JobC = StatsJob & { color: string };
type RunC = Run & { job: JobC };

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const parseKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const dayShort = (ts: number) => {
  const d = new Date(ts);
  return `${d.getDate()} ${months()[d.getMonth()]}`;
};
const dayLong = (ts: number) => `${dayShort(ts)}, ${weekdaysLong()[new Date(ts).getDay()]}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const runAt = (r: Run) => r.endedAt || r.startedAt;
const runSec = (r: Run) => Math.max(0, ((r.endedAt || 0) - (r.startedAt || 0)) / 1000);

// ---------------------------------------------------------------- model

function build(data: StatsData, period: number) {
  const now = data.at;
  const t = new Date(now);
  const days = Array.from({ length: period }, (_, i) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - (period - 1 - i)).getTime());
  const keys = days.map(dayKey);
  const index = new Map(keys.map((k, i) => [k, i]));
  const start = days[0];
  const prevStart = new Date(t.getFullYear(), t.getMonth(), t.getDate() - (2 * period - 1)).getTime();

  const jobs: JobC[] = data.jobs.map((j, i) => ({ ...j, color: PALETTE[i % PALETTE.length] }));
  const happened: RunC[] = jobs
    .flatMap((j) => j.runs.map((r) => ({ ...r, job: j })))
    .filter((r) => runAt(r) >= start)
    .sort((a, b) => a.startedAt - b.startedAt);
  const runs = happened.filter((r) => r.kind !== 'link');

  const ledgerKeys = Object.keys(data.ledger).sort();
  const sum = (from: number, to: number) => {
    const s = { bytes: 0, files: 0, runs: 0, ok: 0, warn: 0, error: 0, stopped: 0, seconds: 0 };
    for (const k of ledgerKeys) {
      const ts = parseKey(k);
      if (ts < from || ts >= to) continue;
      const d = data.ledger[k];
      for (const f of Object.keys(s) as (keyof typeof s)[]) s[f] += d[f] || 0;
    }
    return s;
  };
  const totals = sum(start, Infinity);
  const prev = sum(prevStart, start);

  // Bytes per day split by job; whatever the ledger has beyond live jobs belongs to deleted ones.
  const perDay = keys.map(() => ({}) as Record<string, number>);
  for (const r of runs) {
    const i = index.get(dayKey(runAt(r)));
    if (i === undefined) continue;
    perDay[i][r.job.id] = (perDay[i][r.job.id] || 0) + (r.bytes || 0);
  }
  keys.forEach((k, i) => {
    const live = Object.values(perDay[i]).reduce((a, b) => a + b, 0);
    const gone = (data.ledger[k]?.bytes || 0) - live;
    if (gone > 0) perDay[i][goneTone().key] = gone;
  });
  const statusPerDay = keys.map((k) => data.ledger[k] || null);
  const errorDays = new Set(keys.filter((k) => (data.ledger[k]?.error || 0) > 0));

  // Size of the copies on disk over time: last measurement at or before each day.
  const valueAt = (field: 'storage' | 'versions', jobId: string, key: string) => {
    let v: number | undefined;
    for (const k of ledgerKeys) {
      if (k > key) break;
      const x = data.ledger[k][field]?.[jobId];
      if (typeof x === 'number') v = x;
    }
    return v;
  };
  const diskJobs = jobs.filter((j) => j.direction !== 'upload');
  const diskData: number[] = [];
  const diskVersions: number[] = [];
  // Runs recorded before size measurements existed: approximate the copy by what was downloaded so far.
  const downloadedBy = (j: JobC, dayEnd: number) =>
    Math.min(j.local?.bytes ?? Infinity, j.runs.reduce((a, r) => (runAt(r) < dayEnd ? a + (r.bytes || 0) : a), 0));
  keys.forEach((k, i) => {
    let d = 0;
    let v = 0;
    for (const j of diskJobs) {
      const today = i === keys.length - 1 && j.local;
      const total = today ? j.local!.bytes : (valueAt('storage', j.id, k) ?? downloadedBy(j, days[i] + DAY));
      const vers = today ? j.local!.versionsBytes : valueAt('versions', j.id, k) || 0;
      d += Math.max(0, total - vers);
      v += Math.min(total, vers);
    }
    diskData.push(d);
    diskVersions.push(v);
  });

  const onDisk = diskJobs.reduce((a, j) => a + (j.local?.bytes || 0), 0);
  const onDiskFiles = diskJobs.reduce((a, j) => a + (j.local?.files || 0), 0);
  const versions = jobs.flatMap((j) => j.versions.map((v) => ({ ...v, job: j, ts: new Date(v.at).getTime() })));
  const versionsBytes = jobs.reduce((a, j) => a + (j.local?.versionsBytes || 0), 0);
  const oldestVersion = versions.reduce((a, v) => Math.min(a, v.ts), Infinity);

  const finished = totals.runs - totals.stopped;
  const success = finished ? (totals.ok / finished) * 100 : null;

  // Most recent first, so the streak counts back from now.
  const all = jobs.flatMap((j) => j.runs.map((r) => ({ ...r, job: j }))).sort((a, b) => runAt(b) - runAt(a));
  let streak = 0;
  for (const r of all) {
    if (r.kind === 'link' || r.status === 'stopped') continue;
    if (r.status !== 'ok') break;
    streak += 1;
  }
  const lastError = all.find((r) => r.status === 'error');
  const maxBy = (f: (r: RunC) => number) => runs.reduce<RunC | null>((a, r) => (f(r) > (a ? f(a) : 0) ? r : a), null);

  const errors = new Map<string, { message: string; count: number; last: number; jobs: Set<string>; status: RunStatus }>();
  for (const r of happened) {
    if (r.status !== 'error' && r.status !== 'warn') continue;
    const message = (r.error || (r.status === 'warn' ? `${r.errors || 0} ${plural(r.errors || 0, tr("файл не скопирован"), tr("файла не скопировано"), tr("файлов не скопировано"))}` : tr("Без описания"))).split('\n')[0].slice(0, 220);
    const e = errors.get(message) || { message, count: 0, last: 0, jobs: new Set<string>(), status: r.status };
    e.count += 1;
    e.last = Math.max(e.last, runAt(r));
    e.jobs.add(r.job.name);
    if (r.status === 'error') e.status = 'error';
    errors.set(message, e);
  }
  for (const j of jobs) {
    if (!j.link || j.link.ok || !j.link.error || errors.has(j.link.error)) continue;
    errors.set(j.link.error, { message: j.link.error, count: 1, last: j.link.at, jobs: new Set([j.name]), status: 'error' });
  }

  const heat = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const r of runs) {
    const d = new Date(r.startedAt);
    heat[(d.getDay() + 6) % 7][d.getHours()] += 1;
  }

  const triggers = new Map<Run['trigger'], number>();
  for (const r of runs) triggers.set(r.trigger, (triggers.get(r.trigger) || 0) + 1);

  const perJob = jobs.map((j) => {
    const rs = runs.filter((r) => r.job.id === j.id);
    const fin = rs.filter((r) => r.status !== 'stopped');
    const ok = fin.filter((r) => r.status === 'ok').length;
    const moved = rs.reduce((a, r) => a + (r.bytes || 0), 0);
    return {
      job: j,
      runs: rs.length,
      success: fin.length ? (ok / fin.length) * 100 : null,
      avgSec: rs.length ? rs.reduce((a, r) => a + runSec(r), 0) / rs.length : null,
      moved,
      avgMoved: rs.length ? moved / rs.length : 0,
      errors: rs.filter((r) => r.status === 'error').length,
      last: j.runs[0] || null,
      spark: keys.map((_, i) => perDay[i][j.id] || 0),
    };
  });

  return {
    now,
    days,
    keys,
    jobs,
    runs,
    totals,
    prev,
    perDay,
    statusPerDay,
    errorDays,
    diskData,
    diskVersions,
    onDisk,
    onDiskFiles,
    versions,
    versionsBytes,
    oldestVersion,
    success,
    streak,
    lastError,
    records: {
      biggest: maxBy((r) => r.bytes || 0),
      fastest: maxBy((r) => r.speed || 0),
      longest: maxBy(runSec),
      files: maxBy((r) => r.files || 0),
    },
    errors: [...errors.values()].sort((a, b) => b.count - a.count || b.last - a.last),
    heat,
    triggers: [...triggers.entries()].sort((a, b) => b[1] - a[1]),
    perJob,
  };
}
type Model = ReturnType<typeof build>;

// ---------------------------------------------------------------- chart helpers

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceTicks(max: number, mode: 'bytes' | 'count', n = 4) {
  if (max <= 0) return [0, mode === 'count' ? 1 : 1024 * 1024];
  let unit = 1;
  if (mode === 'bytes') while (max / unit >= 1024) unit *= 1024;
  const raw = max / unit / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  if (mode === 'count') step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(max / unit / step) * step;
  const out: number[] = [];
  for (let k = 0; k * step <= top + 1e-9; k++) out.push(k * step * unit);
  return out;
}

const axisBytes = (v: number) => (v ? bytes(v, 0) : '0');

type TipState = { x: number; y: number; node: ReactNode } | null;
function Tip({ tip }: { tip: TipState }) {
  if (!tip) return null;
  const left = Math.min(tip.x + 16, window.innerWidth - 270);
  const top = Math.min(tip.y + 16, window.innerHeight - 200);
  // Cards keep a transform from their entrance animation, which would turn `fixed` into card-relative.
  return createPortal(
    <div className="pointer-events-none fixed z-50 min-w-[170px] max-w-[260px] rounded-xl border border-line bg-surface px-3 py-2.5 text-[12px] shadow-pop" style={{ left, top }}>
      {tip.node}
    </div>,
    document.body,
  );
}
function TipTitle({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 font-medium text-ink">{children}</div>;
}
function TipRow({ color, label, value, strong }: { color?: string; label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={cx('flex items-center justify-between gap-4 py-[1px]', strong && 'mt-1 border-t border-line pt-1.5')}>
      <span className="flex min-w-0 items-center gap-1.5 truncate text-ink-2">
        {color && <i className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: color }} />}
        {label}
      </span>
      <span className={cx('num shrink-0', strong ? 'font-medium text-ink' : 'text-ink')}>{value}</span>
    </div>
  );
}

function Legend({ items }: { items: Tone[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-ink-2">
      {items.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <i className="h-2 w-2 rounded-[3px]" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function StackedBars({
  days,
  series,
  value,
  mode,
  height = 210,
  mark,
  extraTip,
}: {
  days: number[];
  series: Tone[];
  value: (i: number, key: string) => number;
  mode: 'bytes' | 'count';
  height?: number;
  mark?: (i: number) => boolean;
  extraTip?: (i: number) => ReactNode;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState>(null);
  const [hi, setHi] = useState<number | null>(null);
  const fmt = mode === 'bytes' ? (v: number) => bytes(v) : (v: number) => String(v);
  const padL = 56;
  const padB = 24;
  const padT = 14;
  const totals = days.map((_, i) => series.reduce((a, s) => a + value(i, s.key), 0));
  const ticks = niceTicks(Math.max(0, ...totals), mode);
  const top = ticks[ticks.length - 1] || 1;
  const iw = Math.max(0, w - padL);
  const ih = height - padB - padT;
  const slot = iw / days.length;
  const bw = Math.max(2, Math.min(30, slot * 0.66));
  const y = (v: number) => padT + ih - (v / top) * ih;
  const every = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor(iw / 58))));

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block overflow-visible" onMouseLeave={() => (setTip(null), setHi(null))}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={w} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t ? '2 5' : undefined} />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-ink-3 text-[10.5px]">
                {mode === 'bytes' ? axisBytes(t) : t}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = padL + slot * i + (slot - bw) / 2;
            let acc = 0;
            return (
              <g key={d} className="transition-opacity duration-150" opacity={hi === null || hi === i ? 1 : 0.4}>
                {hi === i && <rect x={padL + slot * i} y={padT} width={slot} height={ih} rx={6} fill="var(--sunken)" opacity={0.6} />}
                {series.map((s) => {
                  const v = value(i, s.key);
                  if (!v) return null;
                  const y0 = y(acc);
                  acc += v;
                  const y1 = y(acc);
                  return <rect key={s.key} x={x} y={y1} width={bw} height={Math.max(1.5, y0 - y1 - (acc > v ? 1 : 0))} rx={Math.min(3, bw / 4)} fill={s.color} className="grow-y" style={{ animationDelay: `${Math.min(i * 14, 500)}ms` }} />;
                })}
                {mark?.(i) && <circle cx={x + bw / 2} cy={y(totals[i]) - 7} r={2.8} fill="var(--err)" className="pop-in" style={{ animationDelay: `${500 + i * 10}ms` }} />}
                {(i % every === 0) && (
                  <text x={x + bw / 2} y={height - 6} textAnchor="middle" className="num fill-ink-3 text-[10.5px]">
                    {dayShort(d)}
                  </text>
                )}
                <rect
                  x={padL + slot * i}
                  y={0}
                  width={slot}
                  height={height}
                  fill="transparent"
                  onMouseMove={(e) => {
                    setHi(i);
                    setTip({
                      x: e.clientX,
                      y: e.clientY,
                      node: (
                        <>
                          <TipTitle>{dayLong(d)}</TipTitle>
                          {series.filter((s) => value(i, s.key)).map((s) => (
                            <TipRow key={s.key} color={s.color} label={s.label} value={fmt(value(i, s.key))} />
                          ))}
                          {!totals[i] && <div className="text-ink-3">{tr("Ничего не было")}</div>}
                          {series.filter((s) => value(i, s.key)).length > 1 && <TipRow strong label={tr("Всего")} value={fmt(totals[i])} />}
                          {extraTip?.(i)}
                        </>
                      ),
                    });
                  }}
                />
              </g>
            );
          })}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}

function AreaChart({ days, layers: all, height = 210 }: { days: number[]; layers: (Tone & { values: number[] })[]; height?: number }) {
  const nonEmpty = all.filter((l) => l.values.some(Boolean));
  const layers = nonEmpty.length ? nonEmpty : all.slice(0, 1);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState>(null);
  const [hi, setHi] = useState<number | null>(null);
  const padL = 56;
  const padB = 24;
  const padT = 14;
  const n = days.length;
  const stacks = days.map((_, i) => {
    let acc = 0;
    return layers.map((l) => (acc += l.values[i]));
  });
  const ticks = niceTicks(Math.max(0, ...stacks.map((s) => s[s.length - 1] || 0)), 'bytes');
  const top = ticks[ticks.length - 1] || 1;
  const iw = Math.max(0, w - padL - 6);
  const ih = height - padB - padT;
  const x = (i: number) => padL + (n > 1 ? (iw * i) / (n - 1) : iw / 2);
  const y = (v: number) => padT + ih - (v / top) * ih;
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
  const uid = useRef(`a${Math.random().toString(36).slice(2, 8)}`).current;

  const line = (li: number) => days.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(stacks[i][li]).toFixed(1)}`).join('');
  const area = (li: number) => {
    const upper = days.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(stacks[i][li]).toFixed(1)}`).join('');
    const lower = days
      .map((_, i) => n - 1 - i)
      .map((i) => `L${x(i).toFixed(1)},${y(li ? stacks[i][li - 1] : 0).toFixed(1)}`)
      .join('');
    return `${upper}${lower}Z`;
  };

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {w > 0 && (
        <svg
          width={w}
          height={height}
          className="block overflow-visible"
          onMouseLeave={() => (setTip(null), setHi(null))}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - padL) / Math.max(1, iw)) * (n - 1))));
            setHi(i);
            setTip({
              x: e.clientX,
              y: e.clientY,
              node: (
                <>
                  <TipTitle>{dayLong(days[i])}</TipTitle>
                  {layers.map((l) => (
                    <TipRow key={l.key} color={l.color} label={l.label} value={bytes(l.values[i])} />
                  ))}
                  <TipRow strong label={tr("Всего на диске")} value={bytes(stacks[i][stacks[i].length - 1])} />
                </>
              ),
            });
          }}
        >
          <defs>
            {layers.map((l, li) => (
              <linearGradient key={l.key} id={`${uid}${li}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={l.color} stopOpacity={0.42} />
                <stop offset="1" stopColor={l.color} stopOpacity={0.06} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={w} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t ? '2 5' : undefined} />
              <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-ink-3 text-[10.5px]">
                {axisBytes(t)}
              </text>
            </g>
          ))}
          <g className="reveal-x">
            {layers.map((l, li) => (
              <g key={l.key}>
                <path d={area(li)} fill={`url(#${uid}${li})`} />
                <path d={line(li)} fill="none" stroke={l.color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            ))}
          </g>
          {days.map((d, i) =>
            i % every === 0 ? (
              <text key={d} x={x(i)} y={height - 6} textAnchor="middle" className="num fill-ink-3 text-[10.5px]">
                {dayShort(d)}
              </text>
            ) : null,
          )}
          {hi !== null && (
            <g className="pointer-events-none">
              <line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + ih} stroke="var(--line-2)" strokeDasharray="3 3" />
              {layers.map((l, li) => (
                <circle key={l.key} cx={x(hi)} cy={y(stacks[hi][li])} r={4} fill="var(--surface)" stroke={l.color} strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}

function Donut({ parts, size = 150, stroke = 18, center }: { parts: (Tone & { value: number })[]; size?: number; stroke?: number; center: ReactNode }) {
  const [tip, setTip] = useState<TipState>(null);
  const [hi, setHi] = useState<string | null>(null);
  const pad = 10;
  const box = size + pad * 2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const mid = box / 2;
  const total = parts.reduce((a, p) => a + p.value, 0);
  const gap = parts.filter((p) => p.value > 0).length > 1 ? 3 : 0;
  let acc = 0;
  return (
    <div className="relative shrink-0" style={{ width: box, height: box }}>
      <svg width={box} height={box} className="-rotate-90" onMouseLeave={() => (setTip(null), setHi(null))}>
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--sunken)" strokeWidth={stroke} />
        {total > 0 &&
          parts.map((p, i) => {
            if (!p.value) return null;
            const len = (p.value / total) * c;
            const off = acc;
            acc += len;
            return (
              <circle
                key={p.key}
                cx={mid}
                cy={mid}
                r={r}
                fill="none"
                stroke={p.color}
                strokeWidth={hi === p.key ? stroke + 6 : stroke}
                strokeDasharray={`${Math.max(0.5, len - gap)} ${c}`}
                strokeDashoffset={-off}
                className="pop-in cursor-default transition-[stroke-width] duration-150"
                style={{ animationDelay: `${120 + i * 70}ms`, transformOrigin: 'center' }}
                onMouseMove={(e) => {
                  setHi(p.key);
                  setTip({ x: e.clientX, y: e.clientY, node: <TipRow color={p.color} label={p.label} value={`${bytes(p.value)} · ${pct(p.value, total)}%`} /> });
                }}
              />
            );
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>
      <Tip tip={tip} />
    </div>
  );
}

function Ring({ value, size = 44 }: { value: number | null; size?: number }) {
  const s = 5;
  const r = (size - s) / 2;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  const color = value === null ? 'var(--line-2)' : v >= 95 ? 'var(--ok)' : v >= 75 ? 'var(--warn)' : 'var(--err)';
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--sunken)" strokeWidth={s} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={s} strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} className="transition-[stroke-dasharray] duration-700" />
    </svg>
  );
}

function Spark({ values, color = 'var(--accent)' }: { values: number[]; color?: string }) {
  const max = Math.max(...values, 0);
  const w = 96;
  const h = 26;
  const bw = w / Math.max(1, values.length);
  return (
    <svg width={w} height={h} className="shrink-0">
      {values.map((v, i) => {
        const bh = max ? Math.max(v ? 2 : 0, (v / max) * h) : 0;
        return <rect key={i} x={i * bw + bw * 0.15} y={h - bh} width={Math.max(1, bw * 0.7)} height={bh} rx={1} fill={color} opacity={v ? 0.85 : 0} className="grow-y" style={{ animationDelay: `${i * 8}ms` }} />;
      })}
      <line x1={0} x2={w} y1={h - 0.5} y2={h - 0.5} stroke="var(--line)" />
    </svg>
  );
}

// ---------------------------------------------------------------- building blocks

function Card({ title, hint, right, children, className, delay = 0 }: { title: ReactNode; hint?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; delay?: number }) {
  return (
    <section className={cx('rise flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-5', className)} style={{ animationDelay: `${delay}ms` }}>
      <header className="mb-4 flex shrink-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
          {hint && <p className="mt-0.5 text-[12px] text-ink-3">{hint}</p>}
        </div>
        {right}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function Kpi({ icon, label, value, sub, side, delay }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; side?: ReactNode; delay: number }) {
  return (
    <div className="rise flex min-w-0 items-end justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5" style={{ animationDelay: `${delay}ms` }}>
      <div className="min-w-0">
        <div className="eyebrow flex items-center gap-1.5">
          <span className="text-ink-3">{icon}</span>
          {label}
        </div>
        <div className="num mt-1.5 truncate text-[22px] font-medium leading-tight tracking-[-0.025em] text-ink">{value}</div>
        {sub && <div className="num mt-0.5 truncate text-[11.5px] text-ink-3">{sub}</div>}
      </div>
      {side}
    </div>
  );
}

function Delta({ now, prev, days }: { now: number; prev: number; days: number }) {
  if (!prev && !now) return <>over {days} {plural(days, tr("день"), tr("дня"), tr("дней"))}</>;
  if (!prev) return <>over {days} {plural(days, tr("день"), tr("дня"), tr("дней"))}</>;
  const d = Math.round(((now - prev) / prev) * 100);
  return (
    <span>
      <span className={d > 0 ? 'text-ok' : d < 0 ? 'text-warn' : ''}>
        {d > 0 ? '↑' : d < 0 ? '↓' : '='} {Math.abs(d)}%
      </span>{' '}
      vs the previous {days} days
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="flex min-h-[120px] flex-1 items-center justify-center rounded-xl border border-dashed border-line px-6 text-center text-[12.5px] text-ink-3">{children}</div>;
}

// ---------------------------------------------------------------- sections

function SizeBars({ jobs }: { jobs: JobC[] }) {
  const [tip, setTip] = useState<TipState>(null);
  const rows = jobs.filter((j) => j.local).sort((a, b) => b.local!.bytes - a.local!.bytes);
  const max = Math.max(1, ...rows.map((j) => j.local!.bytes));
  if (!rows.length) return <Empty>{tr("Размер появится после первой копии на компьютер")}</Empty>;
  return (
    <div className="space-y-3.5" onMouseLeave={() => setTip(null)}>
      {rows.map((j, i) => {
        const l = j.local!;
        return (
          <div
            key={j.id}
            onMouseMove={(e) =>
              setTip({
                x: e.clientX,
                y: e.clientY,
                node: (
                  <>
                    <TipTitle>{j.name}</TipTitle>
                    <TipRow color={j.color} label={tr("Текущие файлы")} value={bytes(l.dataBytes)} />
                    <TipRow color="var(--line-2)" label={tr("Резервные версии")} value={bytes(l.versionsBytes)} />
                    <TipRow strong label={`${l.files.toLocaleString('en-US')} ${plural(l.files, tr("файл"), tr("файла"), tr("файлов"))}`} value={bytes(l.bytes)} />
                  </>
                ),
              })
            }
          >
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="flex min-w-0 items-center gap-2 truncate text-ink">
                <i className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: j.color }} />
                <span className="truncate">{j.name}</span>
              </span>
              <span className="num shrink-0 text-ink-2">
                {bytes(l.bytes)}
                {l.versionsBytes > 0 && <span className="text-ink-3"> · versions {bytes(l.versionsBytes)}</span>}
              </span>
            </div>
            <div className="flex h-[10px] overflow-hidden rounded-full bg-sunken">
              <div className="grow-x flex h-full" style={{ width: `${(l.bytes / max) * 100}%`, animationDelay: `${i * 70}ms` }}>
                <div className="h-full" style={{ width: `${pct(l.dataBytes, l.bytes)}%`, background: j.color }} />
                <div className="h-full bg-[repeating-linear-gradient(-45deg,var(--line-2)_0_3px,transparent_3px_6px)]" style={{ width: `${pct(l.versionsBytes, l.bytes)}%` }} />
              </div>
            </div>
          </div>
        );
      })}
      <Tip tip={tip} />
    </div>
  );
}

function VersionsTimeline({ m }: { m: Model }) {
  const [tip, setTip] = useState<TipState>(null);
  const jobs = m.jobs.filter((j) => j.direction === 'download');
  const maxBytes = Math.max(1, ...m.versions.map((v) => v.bytes || 0));
  if (!jobs.length) return <Empty>{tr("Резервные версии ведутся у заданий «с сервера на компьютер»")}</Empty>;
  return (
    <div className="space-y-5" onMouseLeave={() => setTip(null)}>
      {jobs.map((j) => {
        const vs = j.versions.map((v) => ({ ...v, ts: new Date(v.at).getTime() }));
        const limited = j.versionsEnabled && j.keepDays > 0;
        const span = limited ? j.keepDays * DAY : Math.max(30 * DAY, ...vs.map((v) => m.now - v.ts));
        const total = vs.reduce((a, v) => a + (v.bytes || 0), 0);
        return (
          <div key={j.id}>
            <div className="mb-2 flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="flex min-w-0 items-center gap-2 truncate text-ink">
                <i className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: j.color }} />
                <span className="truncate">{j.name}</span>
              </span>
              <span className="num shrink-0 text-ink-3">
                {!j.versionsEnabled ? (
                  tr("версии выключены")
                ) : (
                  <>
                    <span className="text-ink-2">
                      {vs.length} {plural(vs.length, tr("версия"), tr("версии"), tr("версий"))}
                    </span>
                    {total > 0 && ` · ${bytes(total)}`} · {limited ? `keeping ${j.keepDays} ${plural(j.keepDays, tr("день"), tr("дня"), tr("дней"))}` : tr("храним все")}
                  </>
                )}
              </span>
            </div>
            <div className={cx('relative h-9 rounded-xl border border-line bg-sunken/50', !j.versionsEnabled && 'opacity-50')}>
              {limited && j.keepDays <= 60 &&
                Array.from({ length: j.keepDays - 1 }, (_, i) => <span key={i} className="absolute inset-y-2 w-px bg-line" style={{ left: `${((i + 1) / j.keepDays) * 100}%` }} />)}
              {!vs.length && j.versionsEnabled && <span className="absolute inset-0 flex items-center justify-center text-[11.5px] text-ink-3">{tr("Пока пусто — сюда попадут файлы, изменённые или удалённые на сервере")}</span>}
              {vs.map((v, i) => {
                const age = m.now - v.ts;
                const left = Math.max(0, Math.min(1, 1 - age / span));
                const r = 7 + 11 * Math.sqrt((v.bytes || 0) / maxBytes);
                const left_ = Math.max(0, Math.ceil((v.ts + span - m.now) / DAY));
                return (
                  <span
                    key={v.name}
                    className="pop-in absolute top-1/2 rounded-full border-2 border-surface transition-transform duration-150 hover:scale-125"
                    style={{ left: `calc(${left * 100}% - ${r / 2}px)`, width: r, height: r, marginTop: -r / 2, background: j.color, animationDelay: `${200 + i * 30}ms` }}
                    onMouseMove={(e) =>
                      setTip({
                        x: e.clientX,
                        y: e.clientY,
                        node: (
                          <>
                            <TipTitle>Version {when(v.ts)}</TipTitle>
                            <TipRow label={tr("Размер")} value={v.bytes == null ? '—' : bytes(v.bytes)} />
                            <TipRow label={tr("Файлов")} value={v.files ?? '—'} />
                            <TipRow label={tr("Удалится")} value={!j.versionsEnabled ? tr("при следующей копии") : limited ? (left_ ? `in ${left_} ${plural(left_, tr("день"), tr("дня"), tr("дней"))}` : tr("при следующей копии")) : tr("не удаляется")} />
                          </>
                        ),
                      })
                    }
                  />
                );
              })}
            </div>
            <div className="num mt-1 flex justify-between text-[10.5px] text-ink-3">
              <span>{!j.versionsEnabled ? tr("удалятся при следующем запуске") : limited ? `deleted after ${j.keepDays} days` : tr("не удаляются")}</span>
              <span>{tr("сейчас")}</span>
            </div>
          </div>
        );
      })}
      <Tip tip={tip} />
    </div>
  );
}

function Heatmap({ heat }: { heat: number[][] }) {
  const [tip, setTip] = useState<TipState>(null);
  const max = Math.max(1, ...heat.flat());
  return (
    <div onMouseLeave={() => setTip(null)}>
      <div className="grid grid-cols-[22px_repeat(24,minmax(0,1fr))] gap-[3px]">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="num text-center text-[9.5px] text-ink-3">
            {h % 3 === 0 ? h : ''}
          </span>
        ))}
        {heat.map((row, d) => (
          <div key={d} className="contents">
            <span className="text-[10.5px] leading-[18px] text-ink-3">{weekdays()[d]}</span>
            {row.map((v, h) => (
              <span
                key={h}
                className="rise aspect-square min-h-[12px] rounded-[4px] transition-transform duration-100 hover:scale-110"
                style={{
                  background: v ? `color-mix(in oklab, var(--accent) ${18 + 82 * (v / max)}%, var(--sunken))` : 'var(--sunken)',
                  animationDelay: `${(d * 24 + h) * 3}ms`,
                }}
                onMouseMove={(e) =>
                  setTip({
                    x: e.clientX,
                    y: e.clientY,
                    node: (
                      <TipRow
                        label={`${weekdays()[d]}, ${pad(h)}:00–${pad(h)}:59`}
                        value={v ? `${v} ${plural(v, tr("запуск"), tr("запуска"), tr("запусков"))}` : tr("нет")}
                      />
                    ),
                  })
                }
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-[10.5px] text-ink-3">
        less often
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <i key={k} className="h-2.5 w-2.5 rounded-[3px]" style={{ background: k ? `color-mix(in oklab, var(--accent) ${18 + 82 * k}%, var(--sunken))` : 'var(--sunken)' }} />
        ))}
        more often
      </div>
      <Tip tip={tip} />
    </div>
  );
}

function Record({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">{icon}</span>
      <div className="min-w-0">
        <div className="text-[11.5px] text-ink-3">{label}</div>
        <div className="num truncate text-[14px] font-medium text-ink">{value}</div>
        {sub && <div className="truncate text-[11px] text-ink-3">{sub}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- page

export function Stats({ state, onSelectJob }: { state: AppState; onSelectJob: (id: string) => void }) {
  const [data, setData] = useState<StatsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState<Period>(() => (localStorage.getItem('bm_stats_period') as Period) || '30');
  const lastRunSig = state.jobs.map((j) => j.lastRun?.id || '').join('|');

  const load = useCallback((force = false) => {
    setLoading(true);
    window.bm
      .stats({ force })
      .then((d) => (setData(d), setError('')))
      .catch((e) => setError(String(e?.message || e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => load(), [load, lastRunSig]);
  useEffect(() => localStorage.setItem('bm_stats_period', period), [period]);

  const m = useMemo(() => (data ? build(data, Number(period)) : null), [data, period]);
  const days = Number(period);

  if (!m) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-[12.5px] text-ink-3">
        {error ? (
          <span className="text-err">{error}</span>
        ) : (
          <>
            <Spinner /> Measuring the copies…
          </>
        )}
      </div>
    );
  }

  const jobTones: Tone[] = m.jobs.map((j) => ({ key: j.id, label: j.name, color: j.color }));
  const gone = goneTone();
  const bytesSeries = m.perDay.some((d) => d[gone.key]) ? [...jobTones, gone] : jobTones;
  const statusSeries: Tone[] = (['ok', 'warn', 'error', 'stopped'] as RunStatus[]).map((s) => ({ key: s, ...statusTone()[s] }));
  const t = m.totals;
  const avgSpeed = t.seconds ? t.bytes / t.seconds : 0;
  const trigTotal = m.triggers.reduce((a, [, n]) => a + n, 0);
  const donut = m.jobs.filter((j) => j.local && j.local.bytes > 0).map((j) => ({ key: j.id, label: j.name, color: j.color, value: j.local!.bytes }));

  return (
    <div className="@container h-full overflow-y-auto">
      <div className="mx-auto max-w-[1280px] px-7 pb-10 pt-6">
        <div className="rise mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="eyebrow">{tr("Все задания")}</div>
            <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink">{tr("Статистика")}</h1>
            <p className="mt-1 text-[12.5px] text-ink-3">
              {m.jobs.length} {plural(m.jobs.length, tr("задание"), tr("задания"), tr("заданий"))} · sizes measured {ago(m.now)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Segmented<Period>
              value={period}
              onChange={setPeriod}
              options={[
                { value: '7', label: tr("7 дней") },
                { value: '30', label: tr("30 дней") },
                { value: '90', label: tr("90 дней") },
                { value: '365', label: tr("Год") },
              ]}
            />
            <IconButton label={tr("Пересчитать")} onClick={() => load(true)} disabled={loading}>
              {loading ? <Spinner size={14} /> : <IRefresh size={15} />}
            </IconButton>
          </div>
        </div>

        {state.jobs.some((j) => j.link && !j.link.ok) && (
          <div className="rise mb-4 rounded-2xl border border-err/30 bg-err/8 px-5 py-4">
            <div className="flex items-center gap-2 text-[13px] font-medium text-err">
              <IAlert size={14} /> No connection
            </div>
            <ul className="mt-2 space-y-1.5">
              {state.jobs
                .filter((j) => j.link && !j.link.ok)
                .map((j) => (
                  <li key={j.id}>
                    <button type="button" className="text-left text-[13px] text-ink hover:text-accent" onClick={() => onSelectJob(j.id)}>
                      <span className="font-medium">{j.name}</span>
                      <span className="text-ink-2"> — {j.link?.error}</span>
                      <span className="text-ink-3"> · {ago(j.link?.at || m.now)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3 @6xl:grid-cols-6">
          <Kpi delay={0} icon={<IDisk size={12} />} label={tr("На диске")} value={bytes(m.onDisk)} sub={`${m.onDiskFiles.toLocaleString('en-US')} ${plural(m.onDiskFiles, tr("файл"), tr("файла"), tr("файлов"))}`} />
          <Kpi
            delay={40}
            icon={<ILayers size={12} />}
            label={tr("Резервные версии")}
            value={`${m.versions.length}`}
            sub={m.versions.length ? `${bytes(m.versionsBytes)} · oldest is ${Math.max(0, Math.floor((m.now - m.oldestVersion) / DAY))} days` : tr("пока не было")}
          />
          <Kpi delay={80} icon={<IDown size={12} />} label={tr("Скачано")} value={bytes(t.bytes)} sub={<Delta now={t.bytes} prev={m.prev.bytes} days={days} />} side={<Spark values={m.perDay.map((d) => Object.values(d).reduce((a, b) => a + b, 0))} />} />
          <Kpi
            delay={120}
            icon={<IHistory size={12} />}
            label={tr("Запусков")}
            value={t.runs}
            sub={
              <span>
                <span className="text-ok">{t.ok}</span> · <span className="text-warn">{t.warn}</span> · <span className="text-err">{t.error}</span>
                {t.stopped ? <span> · {t.stopped} stopped</span> : null}
              </span>
            }
          />
          <Kpi delay={160} icon={<ICheck size={12} />} label={tr("Успешность")} value={m.success === null ? '—' : `${Math.round(m.success)}%`} sub={m.streak ? `${m.streak} ${tr("успешных подряд")}` : tr("серии пока нет")} side={<Ring value={m.success} />} />
          <Kpi delay={200} icon={<IClock size={12} />} label={tr("В работе")} value={duration(t.seconds)} sub={avgSpeed ? `${speed(avgSpeed)} on average` : `${t.files.toLocaleString('en-US')} files`} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 @5xl:grid-cols-12">
          <Card
            className="@5xl:col-span-12"
            delay={120}
            title={tr("Сколько скачано по дням")}
            hint={tr("Объём, переданный за каждый день. Красная точка — в этот день были ошибки.")}
            right={<Legend items={bytesSeries} />}
          >
            <StackedBars
              days={m.days}
              series={bytesSeries}
              value={(i, k) => m.perDay[i][k] || 0}
              mode="bytes"
              height={230}
              mark={(i) => m.errorDays.has(m.keys[i])}
              extraTip={(i) => {
                const d = m.statusPerDay[i];
                return d?.runs ? <TipRow strong label={tr("Запусков")} value={`${d.runs}${d.error ? ` · ${d.error} errors` : ''}`} /> : null;
              }}
            />
          </Card>

          <Card className="@5xl:col-span-6" delay={160} title={tr("Запуски и их итог")} hint={tr("Сколько раз запускались копии и чем закончились")} right={<Legend items={statusSeries.slice(0, 3)} />}>
            <StackedBars days={m.days} series={statusSeries} value={(i, k) => (m.statusPerDay[i]?.[k as RunStatus] as number) || 0} mode="count" height={200} />
          </Card>

          <Card
            className="@5xl:col-span-6"
            delay={200}
            title={tr("Рост копий на диске")}
            hint={tr("Сколько занимают копии на компьютере вместе с версиями")}
            right={
              <Legend
                items={[
                  { key: 'd', label: tr("Файлы"), color: 'var(--accent)' },
                  { key: 'v', label: tr("Версии"), color: '#5b74d6' },
                ]}
              />
            }
          >
            <AreaChart
              days={m.days}
              height={200}
              layers={[
                { key: 'd', label: tr("Текущие файлы"), color: 'var(--accent)', values: m.diskData },
                { key: 'v', label: tr("Резервные версии"), color: '#5b74d6', values: m.diskVersions },
              ]}
            />
          </Card>

          <Card className="@5xl:col-span-7" delay={240} title={tr("Сколько весит каждая копия")} hint={tr("Полоска со штриховкой — резервные версии внутри копии")}>
            <SizeBars jobs={m.jobs} />
          </Card>

          <Card className="@5xl:col-span-5" delay={280} title={tr("Доля на диске")}>
            {donut.length ? (
              <div className="flex items-center gap-6">
                <Donut
                  parts={donut}
                  center={
                    <>
                      <span className="num text-[17px] font-medium tracking-[-0.02em] text-ink">{bytes(m.onDisk)}</span>
                      <span className="text-[11px] text-ink-3">{tr("всего")}</span>
                    </>
                  }
                />
                <ul className="min-w-0 flex-1 space-y-2 text-[12.5px]">
                  {donut
                    .sort((a, b) => b.value - a.value)
                    .map((p) => (
                      <li key={p.key} className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 truncate text-ink-2">
                          <i className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: p.color }} />
                          <span className="truncate">{p.label}</span>
                        </span>
                        <span className="num shrink-0 text-ink">{pct(p.value, m.onDisk)}%</span>
                      </li>
                    ))}
                </ul>
              </div>
            ) : (
              <Empty>{tr("Здесь появится распределение, когда будут копии на диске")}</Empty>
            )}
          </Card>

          <Card
            className="@5xl:col-span-12"
            delay={320}
            title={tr("Резервные версии")}
            hint={tr("Каждая точка — снимок файлов, которые изменились или удалились на сервере. Чем больше точка, тем тяжелее снимок. Старше срока хранения — удаляются автоматически.")}
          >
            <VersionsTimeline m={m} />
          </Card>

          <Card className="@5xl:col-span-7" delay={360} title={tr("Когда идут копии")} hint={tr("Запуски по дням недели и часам")}>
            <Heatmap heat={m.heat} />
          </Card>

          <Card className="@5xl:col-span-5" delay={400} title={tr("Рекорды периода")}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
              <Record icon={<IDisk size={14} />} label={tr("Самый большой запуск")} value={m.records.biggest?.bytes ? bytes(m.records.biggest.bytes) : '—'} sub={m.records.biggest?.bytes ? `${m.records.biggest.job.name}, ${when(runAt(m.records.biggest))}` : undefined} />
              <Record icon={<IBolt size={14} />} label={tr("Максимальная скорость")} value={m.records.fastest?.speed ? speed(m.records.fastest.speed) : '—'} sub={m.records.fastest?.speed ? m.records.fastest.job.name : undefined} />
              <Record icon={<IClock size={14} />} label={tr("Самый долгий")} value={m.records.longest ? duration(runSec(m.records.longest)) : '—'} sub={m.records.longest ? `${m.records.longest.job.name}, ${when(runAt(m.records.longest))}` : undefined} />
              <Record icon={<IFile size={14} />} label={tr("Больше всего файлов")} value={m.records.files?.files ? m.records.files.files.toLocaleString('en-US') : '—'} sub={m.records.files?.files ? m.records.files.job.name : undefined} />
              <Record icon={<ICheck size={14} />} label={tr("Успешных подряд")} value={m.streak || '—'} sub={tr("считая от последнего запуска")} />
              <Record icon={<IAlert size={14} />} label={tr("Последняя ошибка")} value={m.lastError ? ago(runAt(m.lastError)) : tr("не было")} sub={m.lastError?.job.name} />
            </div>
          </Card>

          <Card className="@5xl:col-span-7" delay={440} title={tr("Ошибки и замечания")} hint={tr("Сгруппированы по тексту, самые частые сверху")}>
            {m.errors.length ? (
              <ul className="divide-y divide-line">
                {m.errors.slice(0, 8).map((e) => (
                  <li key={e.message} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className={cx('num mt-0.5 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-[11.5px] font-medium', e.status === 'error' ? 'bg-err/12 text-err' : 'bg-warn/12 text-warn')}>
                      {e.count}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-[12.5px] text-ink">{e.message}</div>
                      <div className="mt-0.5 truncate text-[11px] text-ink-3">
                        {[...e.jobs].join(', ')} · last {when(e.last)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>
                <span className="flex items-center gap-2 text-ok">
                  <ICheck size={14} /> No errors in this period
                </span>
              </Empty>
            )}
          </Card>

          <Card className="@5xl:col-span-5" delay={480} title={tr("Как запускались")}>
            {trigTotal ? (
              <>
                <div className="flex h-3 overflow-hidden rounded-full bg-sunken">
                  {m.triggers.map(([k, n], i) => (
                    <div key={k} className="grow-x h-full border-r-2 border-surface last:border-r-0" style={{ width: `${(n / trigTotal) * 100}%`, background: triggerTone()[k]?.color || 'var(--ink-3)', animationDelay: `${i * 80}ms` }} />
                  ))}
                </div>
                <ul className="mt-4 space-y-2 text-[12.5px]">
                  {m.triggers.map(([k, n]) => (
                    <li key={k} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 text-ink-2">
                        <i className="h-2 w-2 rounded-[3px]" style={{ background: triggerTone()[k]?.color || 'var(--ink-3)' }} />
                        {triggerTone()[k]?.label || k}
                      </span>
                      <span className="num text-ink">
                        {n} <span className="text-ink-3">· {pct(n, trigTotal)}%</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Empty>{tr("Запусков за период не было")}</Empty>
            )}
          </Card>

          <Card className="@5xl:col-span-12" delay={520} title={tr("По заданиям")} hint={`Over ${days} ${plural(days, tr("день"), tr("дня"), tr("дней"))}. Click a row to open the job.`}>
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-ink-3">
                    <th className="px-2 pb-2 font-medium">{tr("Задание")}</th>
                    <th className="px-2 pb-2 text-right font-medium">{tr("Запусков")}</th>
                    <th className="px-2 pb-2 font-medium">{tr("Успешно")}</th>
                    <th className="px-2 pb-2 text-right font-medium">{tr("Ср. время")}</th>
                    <th className="px-2 pb-2 text-right font-medium">{tr("Ср. объём")}</th>
                    <th className="px-2 pb-2 text-right font-medium">{tr("Скачано")}</th>
                    <th className="px-2 pb-2 font-medium">{tr("По дням")}</th>
                    <th className="px-2 pb-2 text-right font-medium">{tr("На диске")}</th>
                    <th className="px-2 pb-2 font-medium">{tr("Последний")}</th>
                  </tr>
                </thead>
                <tbody>
                  {m.perJob.map((r) => (
                    <tr key={r.job.id} className="cursor-pointer transition-colors hover:bg-sunken/50" onClick={() => onSelectJob(r.job.id)}>
                      <td className="rounded-l-lg border-t border-line px-2 py-2.5">
                        <span className="flex min-w-0 items-center gap-2">
                          <i className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: r.job.color }} />
                          <span className="truncate text-ink">{r.job.name}</span>
                          {r.job.paused && <span className="text-[11px] text-ink-3">{tr("пауза")}</span>}
                        </span>
                      </td>
                      <td className="num border-t border-line px-2 py-2.5 text-right text-ink">{r.runs || '—'}</td>
                      <td className="border-t border-line px-2 py-2.5">
                        {r.success === null ? (
                          <span className="text-ink-3">—</span>
                        ) : (
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-sunken">
                              <span className="block h-full rounded-full" style={{ width: `${r.success}%`, background: r.success >= 95 ? 'var(--ok)' : r.success >= 75 ? 'var(--warn)' : 'var(--err)' }} />
                            </span>
                            <span className="num text-ink-2">{Math.round(r.success)}%</span>
                          </span>
                        )}
                      </td>
                      <td className="num border-t border-line px-2 py-2.5 text-right text-ink-2">{r.avgSec === null ? '—' : duration(r.avgSec)}</td>
                      <td className="num border-t border-line px-2 py-2.5 text-right text-ink-2">{r.runs ? bytes(r.avgMoved) : '—'}</td>
                      <td className="num border-t border-line px-2 py-2.5 text-right text-ink">{r.moved ? bytes(r.moved) : '—'}</td>
                      <td className="border-t border-line px-2 py-2.5">
                        <Spark values={r.spark} color={r.job.color} />
                      </td>
                      <td className="num border-t border-line px-2 py-2.5 text-right text-ink-2">{r.job.local ? bytes(r.job.local.bytes) : r.job.direction === 'upload' ? <span className="text-ink-3">{tr("на сервере")}</span> : '—'}</td>
                      <td className="rounded-r-lg border-t border-line px-2 py-2.5">
                        {r.last ? (
                          <span className="flex items-center gap-2 whitespace-nowrap text-ink-2">
                            <Dot status={r.last.status} />
                            {ago(runAt(r.last))}
                          </span>
                        ) : (
                          <span className="text-ink-3">{tr("не запускалось")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

