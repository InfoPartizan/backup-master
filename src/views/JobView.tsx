import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { AppState, Job, Progress } from '../lib/types';
import { isDbJob, isLocalJob, jobDirectionText, scheduleText, sourceText, when } from '../lib/format';
import { Route } from '../components/Route';
import { Button, Callout, Collapse, cx, IconButton, Menu, Sheet, Spinner } from '../components/ui';
import { IAlert, ICopy, IExternal, IMore, IPlay, IScan, IStop, ITrash } from '../components/icons';
import { Overview } from './Overview';
import { Changes } from './Changes';
import { History } from './History';
import { JobSettings } from './JobSettings';
import { DbJobSettings } from './DbJobSettings';
import { Dumps } from './Dumps';

export type Tab = 'overview' | 'changes' | 'dumps' | 'history' | 'settings';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: t("Обзор") },
  { id: 'changes', label: t("Анализ") },
  { id: 'history', label: t("История") },
  { id: 'settings', label: t("Настройки") },
];

const DB_TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: t("Обзор") },
  { id: 'dumps', label: t("Дампы") },
  { id: 'history', label: t("История") },
  { id: 'settings', label: t("Настройки") },
];

export function JobView({ state, job, progress, tab: asked, onTab, onDeleted }: { state: AppState; job: Job; progress?: Progress; tab: Tab; onTab: (t: Tab) => void; onDeleted: () => void }) {
  const db = isDbJob(job);
  const tab: Tab = db && asked === 'changes' ? 'dumps' : !db && asked === 'dumps' ? 'changes' : asked;
  const conn = state.connections.find((c) => c.id === job.connectionId);
  const running = state.runner.running[job.id];
  const queued = state.runner.queued.includes(job.id);
  const isRun = running?.kind === 'run';
  const isCheck = running?.kind === 'check';
  const next = state.runner.nextRuns[job.id];
  const [startError, setStartError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dropLocal, setDropLocal] = useState(false);
  const [dropRemote, setDropRemote] = useState(false);
  const [dropReady, setDropReady] = useState(false);
  const [dropError, setDropError] = useState('');
  const [dropping, setDropping] = useState(false);
  const [compact, setCompact] = useState(false);

  useEffect(() => setStartError(''), [job.id]);
  useEffect(() => setCompact(false), [tab]);

  const start = async () => {
    setStartError('');
    const r = await window.bm.runJob(job.id);
    if (!r.ok && r.error) setStartError(r.error);
  };

  const duplicate = async () => {
    const { id: _id, lastRun: _lr, createdAt: _c, link: _link, ...rest } = job;
    await window.bm.saveJob({ ...rest, name: `${job.name} (копия)` });
  };

  const onScroll = (el: HTMLElement) => {
    const room = el.scrollHeight - el.clientHeight;
    setCompact((c) => (c ? el.scrollTop > 2 : el.scrollTop > 36 && room > 240));
  };

  const askDelete = () => {
    setDropLocal(false);
    setDropRemote(false);
    setDropError('');
    setDropReady(false);
    setConfirmDelete(true);
    window.setTimeout(() => setDropReady(true), 400);
  };

  const remove = async () => {
    setDropping(true);
    const r = await window.bm.deleteJob(job.id, { local: dropLocal, remote: dropRemote });
    setDropping(false);
    if (!r.ok) {
      setDropError(r.error);
      return;
    }
    setConfirmDelete(false);
    onDeleted();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cx('morph relative z-10 shrink-0 px-9', compact ? 'pt-3.5 shadow-[0_14px_28px_-24px_rgba(0,0,0,0.45)]' : 'pt-7')}>
        <div className={cx('flex gap-4', compact ? 'items-center' : 'items-start')}>
          <div className="min-w-0 flex-1">
            <Collapse open={!compact}>
              <div className="eyebrow pb-1.5">{job.group || jobDirectionText(job)}</div>
            </Collapse>
            <h1 className={cx('morph truncate font-semibold leading-tight tracking-[-0.025em]', compact ? 'text-[17px]' : 'text-[24px]')}>{job.name || t("Без названия")}</h1>
            <Collapse open={!compact}>
              <div className="num pt-1 text-[12.5px] text-ink-3">
                {scheduleText(job.schedule)}
                {state.settings.paused && job.schedule.kind !== 'manual' ? t(" · расписание на паузе") : next ? ` · следующий ${when(next)}` : ''}
              </div>
            </Collapse>
          </div>
          <div className={cx('morph flex shrink-0 items-center gap-2', compact ? 'pt-0' : 'pt-4')}>
            {!db && (
              <Button onClick={() => onTab('changes')} icon={isCheck ? <Spinner size={13} /> : <IScan size={14} />} disabled={isRun || queued}>
                Анализ
              </Button>
            )}
            {isRun || queued ? (
              <Button variant="secondary" size="lg" onClick={() => window.bm.stopJob(job.id)} icon={<IStop size={12} />} disabled={running?.stopping}>
                {running?.stopping ? t("Останавливаю…") : queued ? t("Убрать из очереди") : t("Остановить")}
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={start} icon={<IPlay size={12} />} disabled={isCheck || (!conn && !isLocalJob(job))}>
                Запустить
              </Button>
            )}
            <Menu
              trigger={(toggle) => (
                <IconButton label={t("Ещё")} onClick={toggle}>
                  <IMore />
                </IconButton>
              )}
              items={[
                { label: t("Открыть папку на ПК"), icon: <IExternal size={14} />, onClick: () => window.bm.openPath(job.localPath) },
                { label: t("Дублировать"), icon: <ICopy size={14} />, onClick: duplicate },
                'sep',
                { label: t("Удалить…"), icon: <ITrash size={14} />, danger: true, onClick: askDelete },
              ]}
            />
          </div>
        </div>
        {startError && <div className="mt-3 text-[12.5px] text-err">{startError}</div>}

        <div className={cx('morph', compact ? 'mt-3' : 'mt-6')}>
          <Route job={job} conn={conn} progress={progress} running={!!running} compact={compact} />
        </div>
        {job.link && !job.link.ok && (
          <div className="mt-4">
            <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
              {job.link.error}
            </Callout>
          </div>
        )}

        <div className={cx('morph flex gap-6 border-b border-line', compact ? 'mt-2.5' : 'mt-6')}>
          {(db ? DB_TABS : TABS).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTab(t.id)}
              className={cx('relative -mb-px h-9 text-[13px] transition-colors', tab === t.id ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
            >
              {t.label}
              {t.id === 'changes' && isCheck && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent breathe" />}
              {tab === t.id && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-accent" />}
            </button>
          ))}
        </div>
      </div>

      <div
        onScroll={tab === 'settings' ? undefined : (e) => onScroll(e.currentTarget)}
        className={cx('min-h-0 flex-1 px-9 pt-6', tab === 'settings' ? 'overflow-hidden' : 'overflow-y-auto pb-10')}
      >
        {tab === 'overview' && <Overview state={state} job={job} conn={conn} progress={progress} onShowHistory={() => onTab('history')} />}
        {tab === 'changes' && <Changes job={job} checking={isCheck} progress={progress} busy={isRun || queued} />}
        {tab === 'dumps' && <Dumps job={job} version={`${job.lastRun?.id || ''}`} />}
        {tab === 'history' && <History job={job} version={`${job.lastRun?.id || ''}`} />}
        {tab === 'settings' &&
          (db ? <DbJobSettings key={job.id} state={state} job={job} onDelete={askDelete} onScroll={onScroll} /> : <JobSettings key={job.id} state={state} job={job} onDelete={askDelete} onScroll={onScroll} />)}
      </div>

      <Sheet
        open={confirmDelete}
        onClose={() => !dropping && setConfirmDelete(false)}
        title={t("Удалить задание?")}
        width={480}
        footer={
          <>
            <div className="flex-1" />
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={dropping}>
              Отмена
            </Button>
            <Button variant="danger" onClick={remove} disabled={dropping}>
              {dropping ? t("Удаляю…") : t("Удалить")}
            </Button>
          </>
        }
      >
        <div className="space-y-3 px-6 py-5 text-[13px] leading-relaxed text-ink-2">
          <p>«{job.name}» пропадёт из списка вместе с историей. Файлы останутся, если не отметить {db ? t("пункт") : t("пункты")} ниже.</p>
          {!db && <label className="flex items-start gap-2.5">
            <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={dropRemote} disabled={dropping || !dropReady} onChange={(e) => dropReady && setDropRemote(e.target.checked)} />
            <span>
              <span className="block text-ink">{isLocalJob(job) ? t("Удалить исходную папку") : t("Удалить папку на сервере")}</span>
              <span className="mono text-[12px] text-ink-3">{sourceText(job, conn)}</span>
            </span>
          </label>}
          <label className="flex items-start gap-2.5">
            <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={dropLocal} disabled={dropping || !dropReady} onChange={(e) => dropReady && setDropLocal(e.target.checked)} />
            <span>
              <span className="block text-ink">{db ? t("Удалить дампы с диска") : t("Удалить копии с диска")}</span>
              <span className="mono text-[12px] text-ink-3">{job.localPath}</span>
            </span>
          </label>
          {(dropLocal || dropRemote) && <p className="text-err">{t("Отмеченные папки удалятся без возможности вернуть.")}</p>}
          {dropError && <p className="text-err">{dropError}</p>}
        </div>
      </Sheet>
    </div>
  );
}
