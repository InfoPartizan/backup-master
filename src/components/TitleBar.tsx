import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { AppState, Progress } from '../lib/types';
import { bytes, plural, speed, transferPct, when } from '../lib/format';
import { cx, Spinner } from './ui';
import { IClock, IGear, IMoon, ISun, IDown, IUp, IBoth, IAlert, IPause, IChart } from './icons';
import type { ThemeName } from '../lib/state';

function MacControls() {
  const [hover, setHover] = useState(false);
  const btn = 'flex h-3 w-3 items-center justify-center rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.22)]';
  return (
    <div className="no-drag flex items-center gap-2 pl-4 pr-3" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button type="button" aria-label={t("Закрыть")} className={cx(btn, 'bg-[#ff5f57]')} onClick={() => window.bm.close()}>
        {hover && <svg width="6" height="6" viewBox="0 0 6 6"><path d="M1 1l4 4M5 1 1 5" stroke="#5a0500" strokeWidth="1.1" strokeLinecap="round" /></svg>}
      </button>
      <button type="button" aria-label={t("Свернуть")} className={cx(btn, 'bg-[#febc2e]')} onClick={() => window.bm.minimize()}>
        {hover && <svg width="6" height="6" viewBox="0 0 6 6"><path d="M1 3h4" stroke="#5a3d00" strokeWidth="1.1" strokeLinecap="round" /></svg>}
      </button>
      <button type="button" aria-label={t("Развернуть")} className={cx(btn, 'bg-[#28c840]')} onClick={() => window.bm.toggleMaximize()}>
        {hover && <svg width="6" height="6" viewBox="0 0 6 6"><path d="M1.2 3.8V1.2h2.6M4.8 2.2v2.6H2.2" stroke="#053a12" strokeWidth="1" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </button>
    </div>
  );
}

function WinControls() {
  const [max, setMax] = useState(false);
  useEffect(() => window.bm.onWindow((w) => setMax(w.maximized)), []);
  const base = 'no-drag flex h-full w-[46px] items-center justify-center text-ink-2 transition-colors hover:bg-sunken hover:text-ink';
  return (
    <div className="flex h-full items-stretch">
      <button type="button" aria-label={t("Свернуть")} className={base} onClick={() => window.bm.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg>
      </button>
      <button type="button" aria-label={max ? t("Восстановить") : t("Развернуть")} className={base} onClick={() => window.bm.toggleMaximize()}>
        {max ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><path d="M2.5 2.5V.5h7v7h-2" /><rect x=".5" y="2.5" width="7" height="7" /></svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x=".5" y=".5" width="9" height="9" /></svg>
        )}
      </button>
      <button type="button" aria-label={t("Закрыть")} className={cx(base, 'hover:!bg-[#c42b1c] hover:!text-white')} onClick={() => window.bm.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0l10 10M10 0 0 10" stroke="currentColor" /></svg>
      </button>
    </div>
  );
}

export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <rect width="24" height="24" rx="6.5" fill="var(--accent)" />
      <path d="M12 5.6v8.2M8.6 10.6 12 14l3.4-3.4M6.4 13.4v4h11.2v-4" fill="none" stroke="var(--accent-ink)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const DirIcon = { download: IDown, upload: IUp, bisync: IBoth };

function StatusLine({ state, progress, onSelectJob }: { state: AppState; progress: Record<string, Progress>; onSelectJob: (id: string) => void }) {
  const { engine, runner, jobs, settings } = state;
  if (engine.state === 'starting' || engine.state === 'stopped') {
    return (
      <span className="flex items-center gap-2 text-ink-3">
        <Spinner size={12} /> Starting the engine…
      </span>
    );
  }
  if (engine.state === 'error' || engine.state === 'missing') {
    return (
      <span className="flex items-center gap-2 text-err" title={engine.error}>
        <IAlert size={14} /> {engine.error || t("Движок недоступен")}
      </span>
    );
  }

  const runIds = Object.keys(runner.running).filter((id) => runner.running[id].kind === 'run');
  if (runIds.length) {
    const total = runIds.reduce((acc, id) => acc + (progress[id]?.speed || 0), 0);
    const queued = runner.queued.length;
    if (runIds.length === 1) {
      const job = jobs.find((j) => j.id === runIds[0]);
      const p = progress[runIds[0]];
      const Icon = DirIcon[job?.direction || 'download'];
      const pct = transferPct(p);
      return (
        <button type="button" className="no-drag flex items-center gap-2 rounded-md px-2 py-0.5 hover:bg-sunken/60" onClick={() => job && onSelectJob(job.id)}>
          <Icon size={13} className="text-accent" />
          <span className="font-medium text-ink">{job?.name}</span>
          <span className="num text-ink-3">
            {p ? (pct !== null ? `${Math.floor(pct)}% · ${speed(p.speed)}` : p.bytes || p.transfers ? `${bytes(p.bytes)} · ${t("ищу файлы")}` : p.checks ? `checking · ${p.checks} files` : t("подключение…")) : t("подключение…")}
            {queued ? ` · ${queued} more queued` : ''}
          </span>
        </button>
      );
    }
    return (
      <span className="num flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-accent breathe" />
        <span className="text-ink">
          Copying {runIds.length} {plural(runIds.length, t("задание"), t("задания"), t("заданий"))}
        </span>
        <span className="text-ink-3">· {speed(total)}{queued ? ` · ${queued} more queued` : ''}</span>
      </span>
    );
  }

  if (state.license.status !== 'active' && state.license.status !== 'checking') {
    return (
      <span className="flex items-center gap-2 text-ink-2">
        <span className="h-1.5 w-1.5 rounded-full bg-err" />
        {state.license.status === 'signed_out' ? t("Войдите, чтобы копии работали") : t("Копии остановлены — нужна лицензия")}
      </span>
    );
  }

  const offline = jobs.filter((j) => j.link && !j.link.ok);
  if (offline.length) {
    const text = offline.length === 1 ? `${offline[0].name}: ${offline[0].link?.error}` : `${offline.length} ${plural(offline.length, t("задание"), t("задания"), t("заданий"))} with no link to the disk or server`;
    return (
      <button type="button" className="no-drag flex max-w-[640px] items-center gap-2 rounded-md px-2 py-0.5 hover:bg-sunken/60" onClick={() => onSelectJob(offline[0].id)}>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-err" />
        <span className="truncate text-ink">{text}</span>
      </button>
    );
  }

  const failed = jobs.filter((j) => j.lastRun?.status === 'error');
  if (failed.length) {
    return (
      <button type="button" className="no-drag flex items-center gap-2 rounded-md px-2 py-0.5 hover:bg-sunken/60" onClick={() => onSelectJob(failed[0].id)}>
        <span className="h-1.5 w-1.5 rounded-full bg-err" />
        <span className="text-ink">
          {failed.length === 1 ? `${failed[0].name}: the last run failed` : `${failed.length} ${plural(failed.length, t("задание"), t("задания"), t("заданий"))} with an error`}
        </span>
      </button>
    );
  }

  if (settings.paused) {
    return (
      <span className="flex items-center gap-2 text-ink-2">
        <IPause size={12} /> Schedule is paused — runs only when you start them
      </span>
    );
  }

  const next = Object.entries(runner.nextRuns).sort((a, b) => a[1].localeCompare(b[1]))[0];
  if (next) {
    const job = jobs.find((j) => j.id === next[0]);
    return (
      <span className="flex items-center gap-2 text-ink-3">
        <span className="h-1.5 w-1.5 rounded-full bg-ok" />
        <span>
          {jobs.some((j) => j.lastRun) ? t("Всё в порядке") : t("Готово к работе")} · next <span className="text-ink-2">{job?.name}</span> {when(next[1])}
        </span>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 text-ink-3">
      <span className="h-1.5 w-1.5 rounded-full bg-ok" />
      {jobs.length ? t("Всё в порядке") : t("Готово к работе")}
    </span>
  );
}

export function TitleBar({
  state,
  progress,
  theme,
  onOpenSettings,
  onSelectJob,
  statsOpen,
  onToggleStats,
}: {
  state: AppState | null;
  progress: Record<string, Progress>;
  theme: ThemeName;
  onOpenSettings: () => void;
  onSelectJob: (id: string) => void;
  statsOpen: boolean;
  onToggleStats: () => void;
}) {
  const platform = window.bm.platform;
  const isMac = platform === 'darwin';
  const runIds = state ? Object.keys(state.runner.running).filter((id) => state.runner.running[id].kind === 'run') : [];
  let agg: number | null = null;
  if (runIds.length) {
    let done = 0;
    let total = 0;
    let known = true;
    for (const id of runIds) {
      const p = progress[id];
      if (!p?.totalBytes || transferPct(p) === null) known = false;
      done += p?.bytes || 0;
      total += p?.totalBytes || 0;
    }
    agg = known && total ? Math.min(0.99, done / total) : null;
  }
  const busy = runIds.length > 0;

  const toggleTheme = () => window.bm.saveSettings({ theme: theme === 'dark' ? 'light' : 'dark' });
  const themeLabel = theme === 'dark' ? t("Включить светлую тему") : t("Включить тёмную тему");
  const [updateVer, setUpdateVer] = useState('');
  const [updateHidden, setUpdateHidden] = useState(() => localStorage.getItem('bm-update-dismissed') || '');
  useEffect(() => {
    const sync = (v: string) => {
      setUpdateVer(v);
      setUpdateHidden(localStorage.getItem('bm-update-dismissed') || '');
    };
    window.bm.updateGet().then((u) => u && sync(u.version));
    const off = window.bm.onUpdate((u) => sync(u.version));
    const dismissed = () => setUpdateHidden(localStorage.getItem('bm-update-dismissed') || '');
    const opened = () => setUpdateHidden('');
    window.addEventListener('bm-update-dismiss', dismissed);
    window.addEventListener('bm-update-open', opened);
    return () => {
      off();
      window.removeEventListener('bm-update-dismiss', dismissed);
      window.removeEventListener('bm-update-open', opened);
    };
  }, []);
  const showUpdate = !!updateVer && updateHidden === updateVer;
  const startUpdate = () => {
    localStorage.removeItem('bm-update-dismissed');
    setUpdateHidden('');
    window.dispatchEvent(new Event('bm-update-open'));
    void window.bm.updateInstall();
  };

  return (
    <header className="drag relative flex h-[46px] shrink-0 items-center border-b border-line bg-chrome" onDoubleClick={(e) => e.target === e.currentTarget && window.bm.toggleMaximize()}>
      {isMac && <MacControls />}
      <div className={cx('flex w-[330px] shrink-0 items-center gap-2.5', !isMac && 'pl-4')}>
        <Mark size={20} />
        <span className="text-[13px] font-semibold tracking-[-0.01em]">
          Backup <span className="font-normal text-ink-3">Master</span>
        </span>
        {state && state.jobs.length > 0 && (state.license.status === 'active' || state.license.status === 'checking') && (
          <button
            type="button"
            onClick={onToggleStats}
            title={statsOpen ? t("Вернуться к заданиям") : t("Статистика копий")}
            className={cx(
              'no-drag ml-2 flex h-7 items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors',
              statsOpen ? 'border-accent/40 bg-accent-soft text-accent' : 'border-transparent text-ink-2 hover:bg-sunken/60 hover:text-ink',
            )}
          >
            <IChart size={13} />
            {t("Статистика")}
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-1 justify-center truncate text-[12.5px]">{state && <StatusLine state={state} progress={progress} onSelectJob={onSelectJob} />}</div>

      <div className="flex shrink-0 items-center gap-1 pr-2">
        {showUpdate && (
          <button
            type="button"
            onClick={startUpdate}
            title={`Update to ${updateVer}`}
            className="no-drag flex h-7 items-center rounded-md bg-accent px-2.5 text-[12px] font-medium text-white hover:brightness-110"
          >
            Update
          </button>
        )}
        {state && (
          <button
            type="button"
            onClick={() => window.bm.saveSettings({ paused: !state.settings.paused })}
            title={state.settings.paused ? t("Включить запуск по расписанию") : t("Поставить расписание на паузу")}
            className={cx(
              'no-drag flex h-7 items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors',
              state.settings.paused ? 'border-warn/40 bg-warn/10 text-warn' : 'border-transparent text-ink-2 hover:bg-sunken/60 hover:text-ink',
            )}
          >
            {state.settings.paused ? <IPause size={13} /> : <IClock size={13} />}
            {state.settings.paused ? t("Пауза") : t("Авто")}
          </button>
        )}
        <button type="button" onClick={toggleTheme} title={themeLabel} aria-label={themeLabel} className="no-drag relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-md text-ink-2 hover:bg-sunken/60 hover:text-ink">
          <span className={cx('morph absolute', theme === 'dark' ? 'translate-y-5 rotate-90 opacity-0' : '')}>
            <ISun size={14} />
          </span>
          <span className={cx('morph absolute', theme === 'dark' ? '' : '-translate-y-5 -rotate-90 opacity-0')}>
            <IMoon size={14} />
          </span>
        </button>
        <button type="button" onClick={onOpenSettings} title={t("Настройки")} aria-label={t("Настройки")} className="no-drag flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-sunken/60 hover:text-ink">
          <IGear size={14} />
        </button>
      </div>
      {!isMac && <WinControls />}

      {busy && (
        <div className="absolute inset-x-0 -bottom-px h-[2px] overflow-hidden">
          {agg === null ? (
            <div className="indeterminate h-full w-1/3 bg-accent/70" />
          ) : (
            <div className="h-full bg-accent transition-[width] duration-700 ease-out" style={{ width: `${Math.max(2, agg * 100)}%` }} />
          )}
        </div>
      )}
    </header>
  );
}