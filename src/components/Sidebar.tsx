import { t } from '../lib/i18n';
import { useMemo, useRef, useState } from 'react';
import { LOCAL, type AppState, type Job, type Progress } from '../lib/types';
import { ago, bytes, transferPct } from '../lib/format';
import { RunTape } from './RunTape';
import { cx, Kbd } from './ui';
import { IBoth, IDb, IDown, IGrip, IPlay, IPlus, ISearch, IStop, IUp, IPlug } from './icons';
import { useTick } from '../lib/state';
const DirIcon = { download: IDown, upload: IUp, bisync: IBoth };
const FILTERS = [
  { id: 'all', label: t("ВСЕ") },
  { id: 'sftp', label: 'SFTP', title: t("Серверы: SFTP, FTP и WebDAV") },
  { id: 'base', label: 'BASE', title: t("Базы данных") },
  { id: 'files', label: 'FILES', title: t("Папки и диски на этом компьютере") },
] as const;
type FilterId = (typeof FILTERS)[number]['id'];

function bucket(job: Job): Exclude<FilterId, 'all'> {
  if (job.kind === 'db') return 'base';
  if (job.connectionId === LOCAL) return 'files';
  return 'sftp';
}

function subtitle(job: Job, running: boolean, queued: boolean, p?: Progress) {
  if (queued) return t("в очереди");
  if (running) {
    if (!p) return t("подключение…");
    if (p.kind === 'check') return `сверка · ${p.checks} файлов`;
    const pct = transferPct(p);
    if (pct !== null) return `${Math.floor(pct)}% · ${bytes(p.bytes)} из ${bytes(p.totalBytes)}`;
    if (p.bytes || p.transfers) return `${bytes(p.bytes)} · ${t("ищу файлы")}`;
    return p.checks ? `сверка · ${p.checks} файлов` : t("подключение…");
  }
  if (job.link && !job.link.ok) return job.link.error;
  const r = job.lastRun;
  if (!r) return t("ещё не запускалось");
  if (r.status === 'error') return r.error || t("ошибка");
  if (r.status === 'stopped') return `остановлено ${ago(r.startedAt)}`;
  return `${ago(r.endedAt)}${r.bytes ? ` · ${bytes(r.bytes)}` : t(" · без изменений")}`;
}

export function Sidebar({
  state,
  progress,
  selected,
  onSelect,
  onCreate,
  onConnections,
}: {
  state: AppState;
  progress: Record<string, Progress>;
  selected: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onConnections: () => void;
}) {
  useTick(30000);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [focused, setFocused] = useState(false);
  const searchOpen = focused || q.length > 0;
  const labelFade = searchOpen ? { transitionDuration: '140ms' } : { transitionDelay: '180ms' };
  const conns = useMemo(() => new Map(state.connections.map((c) => [c.id, c])), [state.connections]);
  const dragRef = useRef<{ id: string; from: number; group: string; y: number; h: number; to: number; moved: boolean; ids: string[] } | null>(null);
  const [dragUi, setDragUi] = useState<{ id: string; to: number; dy: number; h: number; group: string } | null>(null);
  const groupDrag = useRef<{ from: number; y: number; h: number; to: number; moved: boolean; names: string[] } | null>(null);
  const [groupUi, setGroupUi] = useState<{ from: number; to: number; dy: number; h: number } | null>(null);
  const typeCount = useMemo(() => new Set(state.jobs.map(bucket)).size, [state.jobs]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = state.jobs.filter((j) => {
      if (filter !== 'all' && bucket(j) !== filter) return false;
      if (!needle) return true;
      const c = conns.get(j.connectionId);
      return [j.name, j.group, j.localPath, j.remotePath, ...(j.remotePaths || []), c?.host].some((s) => s && s.toLowerCase().includes(needle));
    });
    const map = new Map<string, Job[]>();
    for (const j of list) {
      const g = j.group?.trim() || '';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(j);
    }
    return [...map.entries()];
  }, [state.jobs, q, conns, filter]);

  const onRowDown = (e: React.PointerEvent, group: string, jobs: Job[], index: number) => {
    if (q.trim() || (e.target as HTMLElement).closest('button')) return;
    const row = e.currentTarget as HTMLElement;
    const h = row.offsetHeight || 64;
    const startY = e.clientY;
    const ids = jobs.map((j) => j.id);
    dragRef.current = { id: ids[index], from: index, group, y: startY, h, to: index, moved: false, ids };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dy = ev.clientY - d.y;
      if (Math.abs(dy) > 5) d.moved = true;
      if (!d.moved) return;
      const to = Math.max(0, Math.min(d.ids.length - 1, d.from + Math.round(dy / d.h)));
      d.to = to;
      setDragUi({ id: d.id, to, dy, h: d.h, group: d.group });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = dragRef.current;
      setDragUi(null);
      if (d?.moved && d.to !== d.from) {
        const nextGroup = [...d.ids];
        const [moved] = nextGroup.splice(d.from, 1);
        nextGroup.splice(d.to, 0, moved);
        let i = 0;
        const order = state.jobs.map((j) => j.id).map((id) => (d.ids.includes(id) ? nextGroup[i++] : id));
        window.bm.reorderJobs(order);
      }
      window.setTimeout(() => {
        dragRef.current = null;
      }, 40);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onGroupDown = (e: React.PointerEvent, index: number) => {
    if (q.trim() || filter !== 'all') return;
    e.preventDefault();
    e.stopPropagation();
    const block = (e.currentTarget as HTMLElement).parentElement;
    const h = block?.offsetHeight || 72;
    const names = groups.map(([name]) => name);
    const startY = e.clientY;
    groupDrag.current = { from: index, y: startY, h, to: index, moved: false, names };
    const move = (ev: PointerEvent) => {
      const d = groupDrag.current;
      if (!d) return;
      const dy = ev.clientY - d.y;
      if (Math.abs(dy) > 5) d.moved = true;
      if (!d.moved) return;
      const to = Math.max(0, Math.min(d.names.length - 1, d.from + Math.round(dy / d.h)));
      d.to = to;
      setGroupUi({ from: d.from, to, dy, h: d.h });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = groupDrag.current;
      setGroupUi(null);
      if (d?.moved && d.to !== d.from) {
        const order = [...d.names];
        const [moved] = order.splice(d.from, 1);
        order.splice(d.to, 0, moved);
        const byGroup = new Map(groups);
        const ids = order.flatMap((name) => (byGroup.get(name) || []).map((j) => j.id));
        const seen = new Set(ids);
        for (const j of state.jobs) if (!seen.has(j.id)) ids.push(j.id);
        window.bm.reorderJobs(ids);
      }
      window.setTimeout(() => {
        groupDrag.current = null;
      }, 40);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <aside className="flex w-[288px] shrink-0 flex-col border-r border-line bg-chrome">
      <div className="flex gap-2 px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={onCreate}
          title={t("Новая копия")}
          style={{ width: searchOpen ? 36 : 'calc(100% - 44px)' }}
          className={cx(
            'morph group flex h-9 shrink-0 items-center overflow-hidden whitespace-nowrap rounded-[10px] bg-accent text-[13px] font-medium text-accent-ink shadow-[inset_0_-1px_0_rgb(0_0_0/0.18),0_6px_16px_-8px_var(--accent)] hover:bg-accent-hover active:translate-y-px',
            searchOpen ? 'gap-0 pl-[10.5px] pr-0' : 'gap-2 pl-3 pr-2',
          )}
        >
          <IPlus size={15} className="shrink-0 transition-transform duration-300 group-hover:rotate-90" />
          <span className={cx('morph', searchOpen && 'opacity-0')} style={labelFade}>
            {t("Новая копия")}
          </span>
          <span className={cx('morph ml-auto rounded-[5px] bg-black/15 px-1.5 py-px font-mono text-[10.5px] text-accent-ink/85', searchOpen && 'opacity-0')} style={labelFade}>
            {window.bm.platform === 'darwin' ? '⌘N' : 'Ctrl N'}
          </span>
        </button>
        <div className="morph relative shrink-0" style={{ width: searchOpen ? 'calc(100% - 44px)' : 36 }}>
          <ISearch size={14} className="pointer-events-none absolute left-[11px] top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            id="job-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQ('');
                e.currentTarget.blur();
              }
            }}
            placeholder={t("Найти задание")}
            title={searchOpen ? undefined : t("Поиск")}
            className={cx(
              'h-9 w-full min-w-0 rounded-[10px] border pl-8 text-[12.5px] outline-none transition-colors',
              searchOpen ? 'border-line-2 bg-surface pr-10 placeholder:text-ink-3' : 'cursor-pointer border-line bg-surface/60 pr-0 placeholder:text-transparent hover:bg-surface',
            )}
          />
          <span className={cx('morph pointer-events-none absolute right-2 top-1/2 -translate-y-1/2', !searchOpen && 'opacity-0')}>
            <Kbd>{window.bm.platform === 'darwin' ? '⌘K' : 'Ctrl K'}</Kbd>
          </span>
        </div>
      </div>

      {typeCount > 1 && (
      <div className="flex gap-1 px-3 pb-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            title={'title' in f ? f.title : undefined}
            onClick={() => setFilter(f.id)}
            className={cx(
              'h-6 flex-1 rounded-md text-[10.5px] font-medium tracking-wide transition-colors',
              filter === f.id ? 'bg-accent text-accent-ink' : 'bg-sunken/70 text-ink-3 hover:text-ink',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.length === 0 && state.jobs.length > 0 && <div className="px-3 py-6 text-center text-[12px] text-ink-3">{t("Ничего не найдено")}</div>}
        {groups.map(([group, jobs], gi) => {
          const gDragging = groupUi?.from === gi;
          let gShift = 0;
          if (groupUi && !gDragging) {
            if (groupUi.from < groupUi.to && gi > groupUi.from && gi <= groupUi.to) gShift = -groupUi.h;
            if (groupUi.from > groupUi.to && gi >= groupUi.to && gi < groupUi.from) gShift = groupUi.h;
          }
          return (
          <div
            key={group || '_'}
            className="relative mb-1"
            style={{
              transform: gDragging ? `translateY(${groupUi.dy}px) scale(1.02)` : gShift ? `translateY(${gShift}px)` : undefined,
              zIndex: gDragging ? 20 : undefined,
              transition: gDragging ? 'box-shadow 160ms ease' : 'transform 180ms cubic-bezier(.2,.7,.2,1)',
            }}
          >
            {groups.length > 1 && (
            <div
              className="group/g flex cursor-grab items-center gap-1 px-3 pb-1.5 pt-3 active:cursor-grabbing"
              onPointerDown={(e) => onGroupDown(e, gi)}
            >
              <IGrip size={12} className={cx('shrink-0 text-ink-3 transition-opacity', gDragging ? 'opacity-100' : 'opacity-0 group-hover/g:opacity-80')} />
              <div className="eyebrow min-w-0 flex-1 truncate">{group || t("Без группы")}</div>
            </div>
            )}
            {jobs.map((job, index) => {
              const run = state.runner.running[job.id];
              const queued = state.runner.queued.includes(job.id);
              const p = progress[job.id];
              const Icon = job.kind === 'db' ? IDb : DirIcon[job.direction];
              const isSel = selected === job.id;
              const pct = run?.kind === 'run' ? transferPct(p) : null;
              const failed = !run && ((job.link && !job.link.ok) || job.lastRun?.status === 'error');
              const dragging = dragUi?.id === job.id && dragUi.group === group;
              const from = dragUi && dragUi.group === group ? jobs.findIndex((j) => j.id === dragUi.id) : -1;
              let shift = 0;
              if (dragUi && dragUi.group === group && !dragging && from >= 0) {
                if (from < dragUi.to && index > from && index <= dragUi.to) shift = -dragUi.h;
                if (from > dragUi.to && index >= dragUi.to && index < from) shift = dragUi.h;
              }
              return (
                <div
                  key={job.id}
                  role="button"
                  tabIndex={0}
                  onPointerDown={(e) => onRowDown(e, group, jobs, index)}
                  onClick={() => {
                    if (dragRef.current?.moved) return;
                    onSelect(job.id);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && onSelect(job.id)}
                  style={{
                    transform: dragging ? `translateY(${dragUi.dy}px) scale(1.03)` : shift ? `translateY(${shift}px)` : undefined,
                    zIndex: dragging ? 20 : undefined,
                    boxShadow: dragging ? '0 18px 40px -16px rgba(0,0,0,.45), 0 0 0 1px var(--line)' : undefined,
                    transition: dragging ? 'box-shadow 160ms ease' : 'transform 180ms cubic-bezier(.2,.7,.2,1)',
                  }}
                  className={cx(
                    'group relative mb-px cursor-grab rounded-[10px] px-3 py-2.5 outline-none active:cursor-grabbing',
                    dragging ? 'bg-surface' : isSel ? 'bg-surface shadow-[0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0/0.04)]' : 'hover:bg-sunken/50',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Icon size={13} className={cx('shrink-0', run ? 'text-accent' : 'text-ink-3')} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{job.name || t("Без названия")}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (run || queued) window.bm.stopJob(job.id);
                        else window.bm.runJob(job.id);
                      }}
                      title={run || queued ? t("Остановить") : t("Запустить сейчас")}
                      className={cx(
                        'flex h-6 w-6 items-center justify-center rounded-md text-ink-2 transition-opacity hover:bg-sunken hover:text-ink',
                        run || queued ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                      )}
                    >
                      {run || queued ? <IStop size={12} /> : <IPlay size={12} />}
                    </button>
                  </div>
                  <div className={cx('num mt-0.5 truncate pl-[21px] text-[11.5px]', failed ? 'text-err' : 'text-ink-3')}>{subtitle(job, !!run, queued, p)}</div>
                  <div className="mt-2 pl-[21px]">
                    {run && run.kind === 'run' ? (
                      <div className="h-[3px] overflow-hidden rounded-full bg-sunken">
                        {pct === null ? <div className="indeterminate h-full w-1/3 bg-accent/70" /> : <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(3, pct)}%` }} />}
                      </div>
                    ) : (
                      <RunTape runs={state.tapes[job.id] || []} slots={28} height={12} gap={2} />
                    )}
                  </div>
                  {job.connectionId !== LOCAL && conns.get(job.connectionId) === undefined && <div className="mt-1 pl-[21px] text-[11px] text-err">{t("подключение удалено")}</div>}
                </div>
              );
            })}
          </div>
          );
        })}
      </nav>

      <div className="border-t border-line p-2">
        <button
          type="button"
          onClick={onConnections}
          className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[12.5px] text-ink-2 transition-colors hover:bg-sunken/60 hover:text-ink"
        >
          <IPlug size={14} />
          {t("Подключения")}
          <span className="num ml-auto text-[11.5px] text-ink-3">{state.connections.length}</span>
        </button>
      </div>
    </aside>
  );
}
