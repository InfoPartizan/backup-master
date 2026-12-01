import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { AppState, Connection, Job, Progress, Run } from '../lib/types';
import { ago, bytes, dbScopeText, duration, engineLabel, dropsExtras, isDbJob, isLocalJob, keepShort, plural, scheduleText, speed, stamp, transferPct, when } from '../lib/format';
import { RunTape } from '../components/RunTape';
import { Button, Callout, cx, Dot } from '../components/ui';
import { IAlert, IFile, IRefresh } from '../components/icons';

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow">{label}</div>
      <div className="num mt-1.5 truncate text-[20px] font-medium tracking-[-0.02em] text-ink">{value}</div>
      {sub && <div className="num mt-0.5 truncate text-[11.5px] text-ink-3">{sub}</div>}
    </div>
  );
}

export function LiveProgress({ job, p, attempt, retries: retryBudget }: { job: Job; p?: Progress; attempt: number; retries?: number }) {
  const pct = transferPct(p);
  const searching = !!p?.totalBytes && pct === null && (p.bytes > 0 || p.transfers > 0);
  const retries = retryBudget || job.perf?.retries || 3;
  const db = isDbJob(job);
  const phase = db
    ? !p
      ? t("Подключаюсь по SSH…")
      : `Получено ${bytes(p.bytes)} в сжатом виде · прошло ${duration(p.elapsed)}`
    : !p
      ? isLocalJob(job)
        ? t("Читаю папки…")
        : t("Подключаюсь к серверу…")
      : !p.totalBytes && !p.transfers
        ? `Сравниваю файлы · проверено ${p.checks}${p.totalChecks ? ` из ${p.totalChecks}` : ''}`
        : null;
  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex items-end justify-between gap-6">
        <div>
          <div className="eyebrow flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent breathe" />
            {attempt > 1 ? `Повторная попытка ${attempt - 1} из ${retries}` : db ? t("Дамп идёт") : t("Копирование идёт")}
          </div>
          <div className="num mt-2 flex items-baseline gap-3">
            <span className="text-[44px] font-light leading-none tracking-[-0.04em] text-ink">{db ? (p ? bytes(p.bytes) : '—') : searching ? bytes(p.bytes) : pct === null ? '—' : `${Math.floor(pct)}%`}</span>
            {searching ? (
              <span className="text-[13px] text-ink-3">{t("перенесено · ещё ищу файлы")}</span>
            ) : (
              p && pct !== null && p.totalBytes > 0 && (
                <span className="text-[13px] text-ink-3">
                  {bytes(p.bytes)} из {bytes(p.totalBytes)}
                </span>
              )
            )}
          </div>
        </div>
        <div className="num grid grid-cols-3 gap-8 text-right">
          <div>
            <div className="eyebrow">{t("Скорость")}</div>
            <div className="mt-1 text-[15px] text-ink">{p ? speed(p.speed) : '—'}</div>
          </div>
          <div>
            <div className="eyebrow">{t("Осталось")}</div>
            <div className="mt-1 text-[15px] text-ink">{!searching && p?.eta != null ? duration(p.eta) : '—'}</div>
          </div>
          <div>
            <div className="eyebrow">{db ? t("Базы") : t("Файлы")}</div>
            <div className="mt-1 text-[15px] text-ink">
              {p ? (searching ? String(p.transfers) : `${p.transfers}${p.totalTransfers ? ` / ${p.totalTransfers}` : ''}`) : '—'}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-5 h-[6px] overflow-hidden rounded-full bg-sunken">
        {pct === null ? <div className="indeterminate h-full w-1/3 rounded-full bg-accent/70" /> : <div className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out" style={{ width: `${Math.max(1.5, pct)}%` }} />}
      </div>
      <div className="num mt-2 flex justify-between text-[11.5px] text-ink-3">
        <span>{searching ? `${t("Ищу, что ещё копировать")} · ${p?.checks ?? 0} · ${duration(p?.elapsed)}` : phase || `Проверено ${p?.checks ?? 0} · прошло ${duration(p?.elapsed)}`}</span>
        {p && p.errors > 0 && (
          <span className="text-warn">
            {p.errors} {plural(p.errors, t("ошибка"), t("ошибки"), t("ошибок"))}
            {p.lastError ? ` · ${p.lastError}` : ''}
          </span>
        )}
      </div>

      {p && p.transferring.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <div className="eyebrow mb-2">{db ? t("Сейчас выгружается") : t("Сейчас передаётся")}</div>
          <ul className="space-y-1.5">
            {p.transferring.map((t) => (
              <li key={t.name} className="grid grid-cols-[16px_minmax(0,1fr)_120px_80px] items-center gap-3 text-[12px]">
                <IFile size={13} className="text-ink-3" />
                <span className="mono truncate text-ink-2" title={t.name}>
                  {t.name}
                </span>
                <span className="h-[3px] overflow-hidden rounded-full bg-sunken">
                  <span className="block h-full rounded-full bg-ink-2" style={{ width: `${t.percentage}%` }} />
                </span>
                <span className="num text-right text-ink-3">{db ? (t.size ? `≈ ${bytes(t.size)}` : '') : bytes(t.size)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const STATUS_HEAD: Record<Run['status'], string> = {
  ok: t("Готово"),
  warn: t("Готово с предупреждениями"),
  error: t("Не удалось"),
  stopped: t("Остановлено"),
};

function LastRun({ job, run, onRetry }: { job: Job; run?: Job['lastRun']; onRetry: () => void }) {
  const [raw, setRaw] = useState(false);
  if (!run) {
    return (
      <div className="rounded-2xl border border-dashed border-line-2 px-6 py-8 text-center">
        <div className="text-[14px] font-medium text-ink">{t("Ещё не запускалось")}</div>
        <div className="mt-1 text-[12.5px] text-ink-3">{isDbJob(job) ? t("Каждый запуск — полный дамп каждой выбранной базы.") : t("Первый запуск скачает всё целиком, дальше — только изменения.")}</div>
        <Button variant="primary" className="mt-4" onClick={onRetry}>
          Запустить сейчас
        </Button>
      </div>
    );
  }
  const dur = (run.endedAt - run.startedAt) / 1000;
  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex items-center gap-2.5">
        <Dot status={run.status} />
        <span className="text-[14px] font-medium text-ink">{STATUS_HEAD[run.status]}</span>
        <span className="text-[12.5px] text-ink-3">{when(run.endedAt)}</span>
        <span className="ml-auto text-[12px] text-ink-3">{ago(run.endedAt)}</span>
      </div>
      {run.error && run.status !== 'stopped' && (
        <div className="mt-4">
          <Callout tone={run.status === 'error' ? 'err' : 'warn'} icon={<IAlert size={14} className={run.status === 'error' ? 'text-err' : 'text-warn'} />}>
            <div>{run.error}</div>
            <div className="mt-2 flex items-center gap-3">
              <Button size="sm" onClick={onRetry} icon={<IRefresh size={12} />}>
                Повторить
              </Button>
              <button type="button" className="text-[12px] text-ink-3 hover:text-ink" onClick={() => setRaw(!raw)}>
                {raw ? t("Скрыть детали") : t("Технические детали")}
              </button>
            </div>
            {raw && <RawError jobId={job.id} runId={run.id} />}
          </Callout>
        </div>
      )}
      <div className="mt-5 grid grid-cols-4 gap-6">
        {isDbJob(job) ? <Stat label={t("Баз")} value={String(run.files)} sub={t("выгружено")} /> : <Stat label={t("Файлов")} value={String(run.files)} sub={run.files ? t("скопировано") : t("всё совпадало")} />}
        <Stat label={t("Объём")} value={bytes(run.bytes)} />
        <Stat label={t("Время")} value={duration(dur)} />
        <Stat label={t("Скорость")} value={dur > 0 && run.bytes ? speed(run.bytes / dur) : '—'} sub={t("в среднем")} />
      </div>
    </div>
  );
}

function RawError({ jobId, runId }: { jobId: string; runId: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    window.bm.history(jobId).then((list) => setText(list.find((r) => r.id === runId)?.rawError || '—'));
  }, [jobId, runId]);
  return <pre className="mono selectable mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px] text-ink-2">{text ?? '…'}</pre>;
}

function Facts({ job, conn, next, paused }: { job: Job; conn?: Connection; next?: string; paused: boolean }) {
  const f = job.filters;
  const filterCount = f.exclude.length + f.include.length + [f.minSize, f.maxSize, f.maxAge, f.minAge, f.excludeIfPresent].filter(Boolean).length + (f.skipHidden ? 1 : 0);
  const nextText = paused ? t("расписание на паузе") : next ? when(next) : '—';
  const rows: [string, string][] = isDbJob(job)
    ? [
        [t("Расписание"), scheduleText(job.schedule)],
        [t("Следующий запуск"), nextText],
        [t("База"), engineLabel[job.db.engine]],
        [t("Что копируем"), dbScopeText(job.db)],
        [t("Хранение"), keepShort(job.keep)],
        [t("Сжатие"), t("gzip на сервере")],
      ]
    : [
        [t("Расписание"), scheduleText(job.schedule)],
        [t("Следующий запуск"), !paused && !next && job.schedule.kind === 'onchange' ? t("после изменений в папке") : nextText],
        [t("Удалённые файлы"), job.direction === 'bisync' ? t("синхронизируются") : dropsExtras(job) ? t("удаляются и в копии") : t("остаются в копии")],
        [t("Версии"), job.versions.enabled && job.direction !== 'bisync' ? (job.versions.keepDays > 0 ? `хранятся ${job.versions.keepDays} ${plural(job.versions.keepDays, t("день"), t("дня"), t("дней"))}` : t("хранятся все")) : t("не хранятся")],
        [t("Сравнение"), job.compare === 'checksum' ? t("по контрольной сумме") : job.compare === 'size' ? t("только по размеру") : t("по размеру и дате")],
        [t("Фильтры"), filterCount ? `${filterCount} ${plural(filterCount, t("правило"), t("правила"), t("правил"))}` : t("нет")],
        [t("Потоков"), `${job.perf.transfers}${conn?.concurrency ? ` · сервер до ${conn.concurrency}` : ''}`],
      ];
  return (
    <div className="rounded-2xl border border-line p-5">
      <dl className="space-y-2.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 text-[12.5px]">
            <dt className="text-ink-3">{k}</dt>
            <dd className="num truncate text-right text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Overview({ state, job, conn, progress, onShowHistory }: { state: AppState; job: Job; conn?: Connection; progress?: Progress; onShowHistory: () => void }) {
  const running = state.runner.running[job.id];
  const tape = state.tapes[job.id] || [];
  const ok = tape.filter((r) => r.status === 'ok').length;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_280px] gap-5">
      <div className="min-w-0 space-y-5">
        {running?.kind === 'run' ? <LiveProgress job={job} p={progress} attempt={running.attempt} retries={running.retries} /> : <LastRun job={job} run={job.lastRun} onRetry={() => window.bm.runJob(job.id)} />}
        <div className="rounded-2xl border border-line p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <span className="eyebrow">{t("Лента запусков")}</span>
            {tape.length > 0 && (
              <button type="button" className="num text-[12px] text-ink-3 hover:text-ink" onClick={onShowHistory}>
                {ok} из {tape.length} успешно · вся история
              </button>
            )}
          </div>
          <RunTape runs={tape} slots={40} height={56} gap={4} interactive running={running?.kind === 'run'} onPick={onShowHistory} />
          <div className="num mt-2 flex justify-between text-[11px] text-ink-3">
            <span>{tape.length ? stamp(tape[tape.length - 1].startedAt) : ''}</span>
            <span>{t("сейчас")}</span>
          </div>
        </div>
      </div>
      <div className={cx('space-y-5')}>
        <Facts job={job} conn={conn} next={state.runner.nextRuns[job.id]} paused={state.settings.paused} />
      </div>
    </div>
  );
}
