import { t } from '../lib/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import type { Connection, Job, Progress } from '../lib/types';
import { bytes, connLabel, dbScopeText, dbTarget, dropsExtras, engineLabel, isDbJob, isLocalJob, jobSources, protoLabel, remoteAbs, shortPath, speed } from '../lib/format';
import { Collapse, cx } from './ui';
import { IDb, IDisk, IExternal, IServer, IShield } from './icons';

function Terminal({
  kind,
  eyebrow,
  title,
  sub,
  path,
  action,
  badge,
  compact,
}: {
  kind: string;
  eyebrow?: string;
  title: string;
  sub?: ReactNode;
  path: string;
  action?: ReactNode;
  badge?: ReactNode;
  compact: boolean;
}) {
  const Icon = kind === 'server' ? IServer : kind === 'db' ? IDb : IDisk;
  return (
    <div className={cx('morph min-w-0 border border-line bg-surface', compact ? 'rounded-[11px] px-2.5 py-2' : 'rounded-[14px] px-4 py-3.5')}>
      <div className="flex items-center gap-2">
        <span className={cx('morph flex shrink-0 items-center justify-center bg-sunken text-ink-2', compact ? 'h-6 w-6 rounded-md' : 'h-7 w-7 rounded-lg')}>
          <Icon size={compact ? 13 : 15} />
        </span>
        <div className="relative h-[18px] min-w-0 flex-1">
          <div className={cx('morph absolute inset-0 flex items-center gap-2', compact ? 'pointer-events-none -translate-y-2 opacity-0' : '')}>
            <span className="eyebrow">{eyebrow || (kind === 'server' ? t("Сервер") : t("Компьютер"))}</span>
            {badge}
          </div>
          <div className={cx('morph absolute inset-0 flex min-w-0 items-center gap-2', compact ? '' : 'pointer-events-none translate-y-2 opacity-0')} title={`${title} · ${path}`}>
            <span className="shrink-0 truncate text-[12.5px] font-medium text-ink">{title}</span>
            {badge}
            <span className="mono selectable min-w-0 truncate text-[11.5px] text-ink-3">{shortPath(path, 40)}</span>
          </div>
        </div>
        <span className="shrink-0">{action}</span>
      </div>
      <Collapse open={!compact}>
        <div className="mt-2.5 truncate text-[13.5px] font-medium text-ink" title={title}>
          {title}
        </div>
        {sub && <div className="truncate text-[12px] text-ink-3">{sub}</div>}
        <div className="mono selectable mt-1.5 truncate text-[12px] text-ink-2" title={path}>
          {shortPath(path, 52)}
        </div>
      </Collapse>
    </div>
  );
}

type Space = { free: number; total: number } | null;

function useSpace(p: string, endedAt: number | undefined, running: boolean) {
  const [space, setSpace] = useState<Space>(null);
  useEffect(() => {
    let alive = true;
    if (p) window.bm.diskSpace(p).then((s) => alive && setSpace(s));
    else setSpace(null);
    return () => {
      alive = false;
    };
  }, [p, endedAt, running]);
  return space;
}

function SpaceText({ space }: { space: Space }) {
  return space ? <span className={cx(space.free / space.total < 0.05 && 'text-err')}>свободно {bytes(space.free)} из {bytes(space.total)}</span> : <>{t("диск не найден")}</>;
}

function OpenButton({ path, compact }: { path: string; compact: boolean }) {
  return (
    <button
      type="button"
      onClick={() => window.bm.openPath(path)}
      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-ink-3 hover:bg-sunken hover:text-ink"
      title={t("Открыть папку")}
    >
      <span className={cx('morph overflow-hidden whitespace-nowrap', compact ? 'w-0 opacity-0' : 'w-[52px]')}>{t("Открыть")}</span>
      <IExternal size={11} />
    </button>
  );
}

const folderName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || p;

export function Route({ job, conn, progress, running, compact = false }: { job: Job; conn?: Connection; progress?: Progress; running: boolean; compact?: boolean }) {
  const localSource = isLocalJob(job);
  const db = isDbJob(job);
  const space = useSpace(job.localPath, job.lastRun?.endedAt, running);
  const sourceSpace = useSpace(localSource ? job.remotePath : '', job.lastRun?.endedAt, running);
  const shield =
    conn?.type === 'sftp' && conn.hostFingerprint ? (
      <span title={`Ключ сервера закреплён: ${conn.hostFingerprint}`} className="shrink-0 text-ok">
        <IShield size={13} />
      </span>
    ) : null;

  const server = db ? (
    <Terminal
      kind="db"
      eyebrow={engineLabel[job.db.engine]}
      compact={compact}
      title={conn ? connLabel(conn) : t("подключение удалено")}
      sub={`по SSH · ${dbScopeText(job.db)}`}
      path={dbTarget(job.db)}
      badge={shield}
    />
  ) : localSource ? (
    <Terminal
      kind="disk"
      eyebrow={t("Исходная папка")}
      compact={compact}
      title={folderName(job.remotePath)}
      sub={<SpaceText space={sourceSpace} />}
      path={job.remotePath}
      action={<OpenButton path={job.remotePath} compact={compact} />}
    />
  ) : (
    <Terminal
      kind="server"
      compact={compact}
      title={conn ? connLabel(conn) : t("подключение удалено")}
      sub={conn ? `${protoLabel(conn)}${conn.name && conn.name !== conn.host ? ` · ${conn.name}` : ''}` : undefined}
      path={jobSources(job).length > 1 ? jobSources(job).map((p) => remoteAbs(conn, p)).join('  ·  ') : remoteAbs(conn, job.remotePath)}
      badge={shield}
    />
  );
  const local = (
    <Terminal
      kind="disk"
      eyebrow={localSource ? t("Копия") : db ? t("Дампы") : undefined}
      compact={compact}
      title={localSource || db ? folderName(job.localPath) : t("Этот компьютер")}
      sub={<SpaceText space={space} />}
      path={job.localPath}
      action={<OpenButton path={job.localPath} compact={compact} />}
    />
  );
  const leftIsServer = job.direction === 'download';
  const both = job.direction === 'bisync';
  const label = running
    ? db
      ? progress?.speed
        ? speed(progress.speed)
        : t("дамп")
      : progress?.kind === 'check' || !progress?.totalBytes
        ? t("сверка")
        : speed(progress.speed)
    : db
      ? t("дамп")
      : both
      ? t("синхронизация")
      : dropsExtras(job)
        ? t("зеркало")
        : t("копия");

  return (
    <div
      className="morph grid items-center"
      style={{ gridTemplateColumns: compact ? 'minmax(0,1fr) minmax(96px,0.32fr) minmax(0,1fr)' : 'minmax(0,1fr) minmax(120px,0.55fr) minmax(0,1fr)' }}
    >
      {leftIsServer ? server : local}
      <div className="relative flex h-full items-center px-1">
        <svg className="h-4 w-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 16" aria-hidden>
          <line x1="0" y1="8" x2="100" y2="8" stroke="var(--line-2)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
          {running && (
            <line
              x1="0"
              y1="8"
              x2="100"
              y2="8"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeDasharray="6 6"
              vectorEffect="non-scaling-stroke"
              className="flow"
            />
          )}
        </svg>
        <span className={cx('absolute right-0 top-1/2 -translate-y-1/2', running ? 'text-accent' : 'text-line-2')}>
          <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden>
            <path d="M0 0 9 5 0 10z" fill="currentColor" />
          </svg>
        </span>
        {both && (
          <span className={cx('absolute left-0 top-1/2 -translate-y-1/2', running ? 'text-accent' : 'text-line-2')}>
            <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden>
              <path d="M9 0 0 5l9 5z" fill="currentColor" />
            </svg>
          </span>
        )}
        <span
          className={cx(
            'morph num absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border',
            compact ? 'px-2 py-[2px] text-[11px]' : 'px-2.5 py-[3px] text-[11.5px]',
            running ? 'border-accent/40 bg-bg text-accent' : 'border-line bg-bg text-ink-3',
          )}
        >
          {label}
        </span>
      </div>
      {leftIsServer ? local : server}
    </div>
  );
}
