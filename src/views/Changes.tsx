import { t } from '../lib/i18n';
import { useMemo, useState } from 'react';
import type { CheckList, CheckResult, Job, Progress } from '../lib/types';
import { ago, dropsExtras, isLocalJob, plural } from '../lib/format';
import { Button, Callout, cx, Spinner } from '../components/ui';
import { IAlert, IChevron, IScan, ISearch } from '../components/icons';

const cache = new Map<string, CheckResult>();

function Group({ title, tone, list, hint, filter }: { title: string; tone: 'accent' | 'info' | 'err' | 'muted'; list?: CheckList; hint?: string; filter: string }) {
  const [open, setOpen] = useState(true);
  const items = useMemo(() => {
    const all = list?.items || [];
    if (!filter) return all;
    const f = filter.toLowerCase();
    return all.filter((x) => x.toLowerCase().includes(f));
  }, [list, filter]);
  if (!list || list.count === 0) return null;
  const color = { accent: 'bg-accent', info: 'bg-info', err: 'bg-err', muted: 'bg-ink-3' }[tone];
  const sign = { accent: '+', info: '~', err: '−', muted: '·' }[tone];
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
        <span className={cx('h-2 w-2 rounded-sm', color)} />
        <span className="text-[13px] font-medium text-ink">{title}</span>
        <span className="num rounded-md bg-sunken px-1.5 py-px text-[11.5px] text-ink-2">{list.count}</span>
        {hint && <span className="text-[12px] text-ink-3">{hint}</span>}
        <IChevron size={12} className={cx('ml-auto text-ink-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="max-h-[320px] overflow-y-auto border-t border-line py-1">
          {items.slice(0, 1500).map((name) => (
            <li key={name} className="mono selectable flex h-7 items-center gap-2.5 px-4 text-[11.5px] text-ink-2 hover:bg-surface-2">
              <span className="w-3 text-center text-ink-3">{sign}</span>
              <span className="truncate" title={name}>
                {name}
              </span>
            </li>
          ))}
          {items.length > 1500 && <li className="px-4 py-2 text-[11.5px] text-ink-3">and {items.length - 1500} more</li>}
          {list.count > list.items.length && <li className="px-4 py-2 text-[11.5px] text-ink-3">Showing the first {list.items.length} of {list.count}</li>}
        </ul>
      )}
    </div>
  );
}

export function Changes({ job, checking, progress, busy }: { job: Job; checking: boolean; progress?: Progress; busy: boolean }) {
  const [result, setResult] = useState<CheckResult | null>(() => cache.get(job.id) || null);
  const [filter, setFilter] = useState('');
  const [prevJob, setPrevJob] = useState(job.id);
  if (prevJob !== job.id) {
    setPrevJob(job.id);
    setResult(cache.get(job.id) || null);
  }

  const run = async () => {
    const r = await window.bm.checkJob(job.id);
    if (r.stopped) return;
    cache.set(job.id, r);
    setResult(r);
  };

  const dl = job.direction === 'download';
  const local = isLocalJob(job);
  const srcName = local ? (dl ? t("в исходной папке") : t("в копии")) : dl ? t("на сервере") : t("на компьютере");
  const dstName = local ? (dl ? t("в копии") : t("в исходной папке")) : dl ? t("на компьютере") : t("на сервере");
  const dropExtras = dropsExtras(job);
  const total = result?.ok ? (result.newFiles?.count || 0) + (result.changed?.count || 0) + (dropExtras ? result.extra?.count || 0 : 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface px-5 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sunken text-ink-2">
          <IScan size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium text-ink">{t("Анализ следующего запуска")}</div>
          <div className="text-[12px] text-ink-3">
            {checking
              ? `Comparing files… ${progress?.checks ?? 0} checked`
              : result?.at
                ? `Checked ${ago(result.at)}${result.hashType && result.hashType !== 'none' ? ` · ${t("сравнение по")} ${result.hashType.toUpperCase()}` : ` · ${t("сравнение по размеру")}`}`
                : t("Ничего не копируется — только сравнение двух сторон.")}
          </div>
        </div>
        {checking ? (
          <Button onClick={() => window.bm.stopJob(job.id)} icon={<Spinner size={13} />}>
            Stop
          </Button>
        ) : (
          <Button onClick={run} disabled={busy}>
            {result ? t("Проверить снова") : t("Проверить")}
          </Button>
        )}
      </div>

      {result && !result.ok && (
        <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
          {result.error}
        </Callout>
      )}

      {result?.ok && !checking && (
        <>
          <div className="flex items-center gap-3">
            <div className="text-[13px] text-ink">
              {total === 0 ? (
                <span>{t("Копия совпадает с источником — копировать нечего.")}</span>
              ) : (
                <span className="num">
                  {total} {plural(total, t("файл"), t("файла"), t("файлов"))} {plural(total, t("изменится"), t("изменятся"), t("изменятся"))}
                </span>
              )}
            </div>
            <div className="relative ml-auto w-[240px]">
              <ISearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("Фильтр по имени")} className="field h-8 pl-8 text-[12px]" />
            </div>
            {total > 0 && (
              <Button variant="primary" onClick={() => window.bm.runJob(job.id)} disabled={busy}>
                Start the copy
              </Button>
            )}
          </div>
          <Group title={`New — will appear in ${dstName}`} tone="accent" list={result.newFiles} filter={filter} />
          <Group title={t("Изменились — будут обновлены")} tone="info" list={result.changed} hint={job.versions.enabled ? t("старые версии сохранятся") : undefined} filter={filter} />
          {job.direction !== 'bisync' && (
            <Group
              title={dropExtras ? `Missing from ${srcName} — will be deleted` : `Only in ${dstName}`}
              tone={dropExtras ? 'err' : 'muted'}
              hint={dropExtras ? (job.versions.enabled ? t("переедут в папку версий") : t("удалятся без возврата")) : t("останутся, режим «копия»")}
              list={result.extra}
              filter={filter}
            />
          )}
          {job.direction === 'bisync' && <Group title={local ? t("Есть только в копии") : t("Есть только на компьютере")} tone="accent" list={result.extra} filter={filter} />}
          <Group title={t("Не удалось прочитать")} tone="err" list={result.errors} filter={filter} />
        </>
      )}
    </div>
  );
}
