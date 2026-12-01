import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { Job, Run } from '../lib/types';
import { bytes, duration, isDbJob, plural, stamp, when } from '../lib/format';
import { Button, cx, Dot } from '../components/ui';
import { IChevron, IFolder, ILayers } from '../components/icons';

const TRIGGER: Record<Run['trigger'], string> = {
  manual: t("вручную"),
  schedule: t("по расписанию"),
  startup: t("при запуске"),
  catchup: t("пропущенный"),
  change: t("после изменений"),
};

const WHAT: Record<string, string> = {
  transferring: t("скопирован"),
  deleting: t("удалён"),
  moving: t("в версии"),
  checking: t("проверка"),
  hashing: t("контрольная сумма"),
  dump: t("дамп"),
};

function RunRow({ run, db }: { run: Run; db: boolean }) {
  const [open, setOpen] = useState(false);
  const dur = (run.endedAt - run.startedAt) / 1000;
  const items = run.items || [];
  return (
    <div className={cx('border-b border-line last:border-0', open && 'bg-surface-2/60')}>
      <button type="button" onClick={() => setOpen(!open)} className="grid w-full grid-cols-[14px_150px_110px_minmax(0,1fr)_90px_80px_14px] items-center gap-4 px-4 py-2.5 text-left text-[12.5px] hover:bg-surface-2">
        <Dot status={run.status} />
        <span className="num text-ink">{stamp(run.startedAt)}</span>
        <span className="text-ink-3">{TRIGGER[run.trigger] || run.trigger}</span>
        <span className={cx('truncate', run.error ? 'text-err' : 'text-ink-2')}>
          {run.error || (db ? `${run.files} ${plural(run.files, t("база"), t("базы"), t("баз"))}` : run.files ? `${run.files} ${plural(run.files, t("файл"), t("файла"), t("файлов"))}${run.deletes ? ` · ${t("удалено")} ${run.deletes}` : ''}${run.moved ? ` · ${t("в версии")} ${run.moved}` : ''}` : t("без изменений"))}
        </span>
        <span className="num text-right text-ink-2">{bytes(run.bytes)}</span>
        <span className="num text-right text-ink-3">{duration(dur)}</span>
        <IChevron size={11} className={cx('text-ink-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="fade-in px-4 pb-4 pl-[46px]">
          {run.attempts > 1 && <div className="mb-2 text-[12px] text-ink-3">Попыток: {run.attempts}</div>}
          {run.rawError && <pre className="mono selectable mb-3 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-2.5 text-[11px] text-ink-2">{run.rawError}</pre>}
          {items.length === 0 ? (
            <div className="text-[12px] text-ink-3">{t("Список файлов пуст.")}</div>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto rounded-lg border border-line bg-surface py-1">
              {items.map((it, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_110px_80px] items-center gap-3 px-3 py-1 text-[11.5px]">
                  <span className={cx('mono truncate', it.error ? 'text-err' : 'text-ink-2')} title={it.error || it.name}>
                    {it.name}
                  </span>
                  <span className={cx('truncate', it.error ? 'text-err' : 'text-ink-3')}>{it.error || WHAT[it.what] || it.what}</span>
                  <span className="num text-right text-ink-3">{bytes(it.size)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function History({ job, version }: { job: Job; version: string }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [versions, setVersions] = useState<{ name: string; at: string; path: string }[]>([]);

  useEffect(() => {
    window.bm.history(job.id).then(setRuns);
    window.bm.versions(job.id).then(setVersions);
  }, [job.id, version]);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="grid grid-cols-[14px_150px_110px_minmax(0,1fr)_90px_80px_14px] gap-4 border-b border-line bg-surface-2 px-4 py-2">
          <span />
          <span className="eyebrow">{t("Когда")}</span>
          <span className="eyebrow">{t("Запуск")}</span>
          <span className="eyebrow">{t("Результат")}</span>
          <span className="eyebrow text-right">{t("Объём")}</span>
          <span className="eyebrow text-right">{t("Время")}</span>
          <span />
        </div>
        {runs === null ? null : runs.length === 0 ? <div className="px-4 py-10 text-center text-[12.5px] text-ink-3">{t("Запусков пока не было")}</div> : runs.map((r) => <RunRow key={r.id} run={r} db={isDbJob(job)} />)}
      </div>

      {!isDbJob(job) && job.direction === 'download' && job.versions.enabled && (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <ILayers size={14} className="text-ink-3" />
            <span className="text-[13px] font-medium">{t("Прежние версии")}</span>
            <span className="text-[12px] text-ink-3">
              {job.versions.keepDays > 0 ? `заменённые и удалённые файлы, хранятся ${job.versions.keepDays} дн.` : t("заменённые и удалённые файлы, хранятся все")}
            </span>
          </div>
          {versions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line-2 px-4 py-5 text-[12.5px] text-ink-3">{t("Пока пусто — сюда попадут файлы, которые изменятся или удалятся на сервере.")}</div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {versions.slice(0, 30).map((v) => (
                <div key={v.name} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
                  <IFolder size={14} className="text-ink-3" />
                  <span className="num min-w-0 flex-1 truncate text-[12.5px]">{when(v.at)}</span>
                  <Button size="sm" variant="ghost" onClick={() => window.bm.openPath(v.path)}>
                    Открыть
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
