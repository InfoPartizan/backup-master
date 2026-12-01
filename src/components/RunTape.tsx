import { t } from '../lib/i18n';
import { useState } from 'react';
import type { Run } from '../lib/types';
import { bytes, duration, stamp } from '../lib/format';
import { cx } from './ui';

const TONE: Record<Run['status'], string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  error: 'bg-err',
  stopped: 'bg-ink-3',
};

/** Past runs as a row of bars: height ~ log(bytes), colour = outcome. Newest on the right. */
export function RunTape({
  runs,
  slots = 24,
  height = 18,
  gap = 2,
  barWidth,
  interactive = false,
  running = false,
  onPick,
}: {
  runs: Run[];
  slots?: number;
  height?: number;
  gap?: number;
  barWidth?: number;
  interactive?: boolean;
  running?: boolean;
  onPick?: (run: Run) => void;
}) {
  const [hover, setHover] = useState<Run | null>(null);
  const list = runs.slice(0, running ? slots - 1 : slots).reverse();
  const max = Math.max(1, ...list.map((r) => r.bytes || 0));
  const scale = (b: number) => (b > 0 ? 0.28 + 0.72 * (Math.log1p(b) / Math.log1p(max)) : 0.16);
  const empty = Math.max(0, slots - list.length - (running ? 1 : 0));

  return (
    <div className="relative">
      <div className="flex items-end" style={{ height, gap }}>
        {Array.from({ length: empty }).map((_, i) => (
          <span key={`e${i}`} className="block rounded-[1.5px] bg-line" style={{ height: 2, width: barWidth, flex: barWidth ? undefined : 1 }} />
        ))}
        {list.map((r) => (
          <span
            key={r.id}
            onMouseEnter={() => interactive && setHover(r)}
            onMouseLeave={() => interactive && setHover(null)}
            onClick={() => onPick?.(r)}
            className={cx('block rounded-[1.5px] transition-opacity', TONE[r.status], interactive && 'hover:opacity-70', hover && hover.id !== r.id && 'opacity-45')}
            style={{ height: Math.max(2, Math.round(height * scale(r.bytes))), width: barWidth, flex: barWidth ? undefined : 1 }}
          />
        ))}
        {running && <span className="breathe block rounded-[1.5px] bg-accent" style={{ height, width: barWidth, flex: barWidth ? undefined : 1 }} />}
      </div>
      {interactive && hover && (
        <div className="pointer-events-none absolute bottom-full left-0 mb-2 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] shadow-pop">
          <div className="num font-medium text-ink">{stamp(hover.startedAt)}</div>
          <div className="num text-ink-3">
            {hover.status === 'error' ? hover.error || t("Ошибка") : `${hover.files} файлов · ${bytes(hover.bytes)} · ${duration((hover.endedAt - hover.startedAt) / 1000)}`}
          </div>
        </div>
      )}
    </div>
  );
}
