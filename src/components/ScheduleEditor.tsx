import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { Direction, Schedule, ScheduleKind } from '../lib/types';
import { when } from '../lib/format';
import { cx, Field, Select } from './ui';

const KINDS: { value: ScheduleKind; label: string }[] = [
  { value: 'manual', label: t("Вручную") },
  { value: 'daily', label: t("Каждый день") },
  { value: 'weekly', label: t("По дням недели") },
  { value: 'interval', label: t("Через интервал") },
  { value: 'onchange', label: t("При изменениях") },
  { value: 'cron', label: t("Своё правило") },
];

const DAYS = [
  { v: 1, l: t("Пн") },
  { v: 2, l: t("Вт") },
  { v: 3, l: t("Ср") },
  { v: 4, l: t("Чт") },
  { v: 5, l: t("Пт") },
  { v: 6, l: t("Сб") },
  { v: 0, l: t("Вс") },
];

const INTERVALS = [
  { value: '15', label: t("каждые 15 минут") },
  { value: '30', label: t("каждые 30 минут") },
  { value: '60', label: t("каждый час") },
  { value: '120', label: t("каждые 2 часа") },
  { value: '180', label: t("каждые 3 часа") },
  { value: '360', label: t("каждые 6 часов") },
  { value: '720', label: t("каждые 12 часов") },
];

export function ScheduleEditor({ value, onChange, direction, localSource = false }: { value: Schedule; onChange: (s: Schedule) => void; direction: Direction; localSource?: boolean }) {
  const [preview, setPreview] = useState<{ runs?: string[]; error?: string }>({});
  const set = (patch: Partial<Schedule>) => onChange({ ...value, ...patch });
  const kinds = KINDS.filter((k) => k.value !== 'onchange' || direction !== 'download' || localSource);

  useEffect(() => {
    if (value.kind === 'manual' || value.kind === 'onchange') {
      setPreview({});
      return;
    }
    const t = setTimeout(() => {
      window.bm.schedulePreview(value).then((r) => setPreview({ runs: r.runs, error: r.error }));
    }, 200);
    return () => clearTimeout(t);
  }, [value]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {kinds.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => set({ kind: k.value })}
            className={cx(
              'h-8 rounded-lg border px-3 text-[12.5px] transition-colors',
              value.kind === k.value ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink',
            )}
          >
            {k.label}
          </button>
        ))}
      </div>

      {value.kind === 'daily' && (
        <Field label={t("Время")}>
          <input type="time" className="field num w-[120px]" value={value.time} onChange={(e) => set({ time: e.target.value || '03:00' })} />
        </Field>
      )}

      {value.kind === 'weekly' && (
        <div className="flex flex-wrap items-end gap-5">
          <Field label={t("Дни")}>
            <div className="flex gap-1">
              {DAYS.map((d) => {
                const on = value.days.includes(d.v);
                return (
                  <button
                    key={d.v}
                    type="button"
                    onClick={() => set({ days: on ? value.days.filter((x) => x !== d.v) : [...value.days, d.v] })}
                    className={cx(
                      'h-8 w-9 rounded-lg border text-[12px] font-medium transition-colors',
                      on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-3 hover:text-ink',
                    )}
                  >
                    {d.l}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label={t("Время")}>
            <input type="time" className="field num w-[120px]" value={value.time} onChange={(e) => set({ time: e.target.value || '03:00' })} />
          </Field>
        </div>
      )}

      {value.kind === 'interval' && (
        <Field label={t("Как часто")}>
          <Select className="w-[200px]" value={String(value.every)} onChange={(v) => set({ every: Number(v) })} options={INTERVALS} />
        </Field>
      )}

      {value.kind === 'onchange' && (
        <Field label={t("Пауза после последнего изменения")} hint={t("Копирование начнётся, когда в папке на компьютере перестанут меняться файлы.")}>
          <div className="flex items-center gap-2">
            <input className="field num w-[84px] text-right" value={value.debounce} onChange={(e) => set({ debounce: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
            <span className="text-ink-3">{t("секунд")}</span>
          </div>
        </Field>
      )}

      {value.kind === 'cron' && (
        <Field
          label={t("Правило cron")}
          error={preview.error ? t("Правило не распознано") : undefined}
          hint={
            <>
              Five fields: minute, hour, day of month, month, day of week. <span className="mono">0 3 * * 1-5</span> {t("— в 03:00 по будням,")} <span className="mono">*/20 9-18 * * *</span> — every 20 minutes during the day.
            </>
          }
        >
          <input className="field mono w-[260px]" value={value.cron} onChange={(e) => set({ cron: e.target.value })} placeholder="0 3 * * *" spellCheck={false} aria-invalid={!!preview.error} />
        </Field>
      )}

      {preview.runs && preview.runs.length > 0 && (
        <div className="num flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
          <span className="eyebrow">{t("Ближайшие")}</span>
          {preview.runs.map((r) => (
            <span key={r} className="text-ink-2">
              {when(r)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
