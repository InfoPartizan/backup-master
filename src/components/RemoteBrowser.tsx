import { t } from '../lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BrowseEntry } from '../lib/types';
import { bytes } from '../lib/format';
import { Callout, cx, Spinner } from './ui';
import { IAlert, IArrowLeft, IFile, IFolder, IHome, IRefresh } from './icons';

function parent(p: string) {
  if (!p || p === '/') return p;
  const trimmed = p.replace(/\/+$/, '');
  const i = trimmed.lastIndexOf('/');
  if (i < 0) return '';
  if (i === 0) return '/';
  return trimmed.slice(0, i);
}

function join(base: string, name: string) {
  if (!base) return name;
  return base.endsWith('/') ? `${base}${name}` : `${base}/${name}`;
}

export function RemoteBrowser({
  connectionId,
  value,
  onChange,
  height = 300,
  selected,
  onToggle,
}: {
  connectionId: string;
  value: string;
  onChange: (p: string) => void;
  height?: number;
  selected?: string[];
  onToggle?: (path: string) => void;
}) {
  const [entries, setEntries] = useState<BrowseEntry[]>([]);
  const [listed, setListed] = useState(value);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState('');
  const [home, setHome] = useState('');
  const gen = useRef(0);
  const busy = loading || value !== listed;

  const load = useCallback(
    async (p: string) => {
      const mine = ++gen.current;
      setLoading(true);
      setError('');
      setEntries([]);
      const r = await window.bm.browse({ connectionId, path: p });
      if (mine !== gen.current) return;
      setLoading(false);
      setListed(p);
      if (r.home) setHome(r.home);
      if (r.ok) setEntries(r.entries || []);
      else {
        setEntries([]);
        setError(r.error || t("Не удалось открыть папку"));
      }
    },
    [connectionId],
  );

  useEffect(() => {
    setEditing('');
    load(value);
  }, [value, load]);

  const go = (p: string) => {
    if (busy || p === value) return;
    onChange(p);
  };

  // Relative paths are shown from the server root; crumbs inside the login
  // folder keep relative values so jobs stay portable if the home moves.
  const crumbs: { label: string; path: string; home?: boolean }[] = [];
  const abs = value.startsWith('/') ? value : home ? `${home.replace(/\/$/, '')}/${value}` : '';
  if (abs) {
    const homeNorm = home.replace(/\/$/, '');
    const relative = !value.startsWith('/');
    const toPath = (a: string) => {
      if (!relative) return a || '/';
      if (a === homeNorm) return '';
      if (a.startsWith(`${homeNorm}/`)) return a.slice(homeNorm.length + 1);
      return a || '/';
    };
    crumbs.push({ label: '/', path: toPath(''), home: !!home && homeNorm === '' });
    let acc = '';
    for (const part of abs.split('/').filter(Boolean)) {
      acc += `/${part}`;
      crumbs.push({ label: part, path: toPath(acc), home: acc === homeNorm });
    }
  } else {
    crumbs.push({ label: '~', path: '', home: true });
    let acc = '';
    for (const part of value.split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${part}` : part;
      crumbs.push({ label: part, path: acc });
    }
  }

  const dirs = entries.filter((e) => e.dir);
  const files = entries.filter((e) => !e.dir);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-1 border-b border-line bg-surface-2 px-2 py-1.5">
        <button type="button" disabled={busy || value === '' || value === '/'} onClick={() => go(parent(value))} className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-sunken disabled:opacity-30" aria-label={t("Наверх")}>
          <IArrowLeft size={14} />
        </button>
        <button type="button" disabled={busy} onClick={() => go('')} className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-sunken disabled:opacity-30" aria-label={t("Домашняя папка")} title={t("Домашняя папка")}>
          <IHome size={14} />
        </button>
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing.trim() && !busy) onChange(editing.trim());
          }}
        >
          <div className="mono flex h-7 items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-md px-1.5 text-[12px]">
            {crumbs.map((c, i) => (
              <span key={c.path + i} className="flex items-center">
                {i > 0 && crumbs[i - 1].label !== '/' && <span className="px-0.5 text-ink-3">/</span>}
                <button
                  type="button"
                  onClick={() => go(c.path)}
                  title={c.home ? t("Домашняя папка") : undefined}
                  className={cx('flex items-center gap-1 rounded px-1 py-0.5 hover:bg-sunken', i === crumbs.length - 1 ? 'text-ink' : 'text-ink-3')}
                >
                  {c.home && <IHome size={11} className="text-accent" />}
                  {c.label}
                </button>
              </span>
            ))}
            <input
              value={editing}
              onChange={(e) => setEditing(e.target.value)}
              className="ml-2 min-w-[80px] flex-1 bg-transparent text-ink-3 outline-none focus:text-ink"
              placeholder={t("или введите путь")}
              spellCheck={false}
              aria-label={t("Путь на сервере")}
            />
          </div>
        </form>
        <button type="button" onClick={() => load(value)} disabled={busy} className="flex h-7 w-7 items-center justify-center rounded-md text-ink-2 hover:bg-sunken disabled:opacity-40" aria-label={t("Обновить")}>
          {loading ? <Spinner size={13} /> : <IRefresh size={14} />}
        </button>
      </div>
      {onToggle && (
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(value)}
            className={cx(
              'flex h-7 items-center gap-2 rounded-lg border px-2.5 text-[12px] font-medium',
              selected?.includes(value) ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface-2 text-ink-2 hover:border-line-2 hover:text-ink',
            )}
          >
            <span className={cx('flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[10px]', selected?.includes(value) ? 'border-accent-ink' : 'border-ink-3')}>{selected?.includes(value) ? '✓' : ''}</span>
            {t("Эта папка")}
          </button>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-3">
            {selected?.length ? `${t("В задании")}: ${selected.length}` : t("Отметьте папки галочкой — все попадут в одну папку на компьютере")}
          </span>
        </div>
      )}
      <div className="overflow-y-auto" style={{ height }}>
        {error ? (
          <div className="p-3">
            <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
              {error}
            </Callout>
          </div>
        ) : !loading && entries.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[12px] text-ink-3">{t("Папка пуста")}</div>
        ) : loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[12px] text-ink-3">
            <Spinner size={14} /> Opening folder…
          </div>
        ) : (
          <ul className={cx('py-1', busy && 'pointer-events-none opacity-50')}>
            {dirs.map((e) => {
              const next = join(listed, e.name);
              const on = !!selected?.includes(next);
              return (
                <li key={`d${e.name}`} className="flex items-center pr-2">
                  <button type="button" disabled={busy} onClick={() => go(next)} className="flex h-8 min-w-0 flex-1 items-center gap-2.5 px-3 text-left hover:bg-surface-2 disabled:hover:bg-transparent">
                    <IFolder size={14} className="shrink-0 text-accent" />
                    <span className="truncate">{e.name}</span>
                  </button>
                  {onToggle && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={on}
                      onClick={() => onToggle(next)}
                      className={cx('mr-1 flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11.5px]', on ? 'text-accent' : 'text-ink-3 hover:bg-surface-2 hover:text-ink')}
                    >
                      <span className={cx('flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border', on ? 'border-accent bg-accent text-[10px] text-accent-ink' : 'border-line-2')}>{on ? '✓' : ''}</span>
                      {t("в копию")}
                    </button>
                  )}
                </li>
              );
            })}
            {files.slice(0, 200).map((e) => (
              <li key={`f${e.name}`} className="flex h-7 items-center gap-2.5 px-3 text-ink-3">
                <IFile size={13} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                <span className="num text-[11.5px]">{bytes(e.size)}</span>
              </li>
            ))}
            {files.length > 200 && <li className="px-3 py-1.5 text-[11.5px] text-ink-3">and {files.length - 200} more files</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
