import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { DumpGroup, Job } from '../lib/types';
import { bytes, keepText, plural, when } from '../lib/format';
import { Button, cx } from '../components/ui';
import { IChevron, IDb, IFile } from '../components/icons';

function Group({ g, open, onToggle }: { g: DumpGroup; open: boolean; onToggle: () => void }) {
  const total = g.files.reduce((s, f) => s + f.size, 0);
  const last = g.files[0];
  return (
    <div className={cx('border-b border-line last:border-0', open && 'bg-surface-2/60')}>
      <button type="button" onClick={onToggle} className="grid w-full grid-cols-[16px_minmax(0,1fr)_150px_110px_90px_14px] items-center gap-4 px-4 py-2.5 text-left text-[12.5px] hover:bg-surface-2">
        <IDb size={14} className="text-ink-3" />
        <span className="mono truncate text-ink">{g.db}</span>
        <span className="num text-ink-2">{last ? when(last.at) : ''}</span>
        <span className="num text-ink-3">
          {g.files.length} {plural(g.files.length, t("дамп"), t("дампа"), t("дампов"))}
        </span>
        <span className="num text-right text-ink-2">{bytes(total)}</span>
        <IChevron size={11} className={cx('text-ink-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="fade-in max-h-[300px] overflow-y-auto px-4 pb-3 pl-[48px]">
          {g.files.map((f) => (
            <li key={f.name} className="grid grid-cols-[14px_150px_minmax(0,1fr)_80px_auto] items-center gap-3 py-1 text-[12px]">
              <IFile size={12} className="text-ink-3" />
              <span className="num text-ink-2">{when(f.at)}</span>
              <span className="mono truncate text-ink-3" title={f.path}>
                {f.name}
              </span>
              <span className="num text-right text-ink-3">{bytes(f.size)}</span>
              <Button size="sm" variant="ghost" onClick={() => window.bm.reveal(f.path)}>
                Показать
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Dumps({ job, version }: { job: Job; version: string }) {
  const [groups, setGroups] = useState<DumpGroup[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    window.bm.dumps(job.id).then(setGroups);
  }, [job.id, version]);

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-[12.5px] text-ink-3">Хранение: {keepText(job.keep)}. Файлы .sql.gz открываются любым архиватором и восстанавливаются штатными mysql или psql.</span>
        <Button size="sm" onClick={() => window.bm.openPath(job.localPath)}>
          Открыть папку
        </Button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="grid grid-cols-[16px_minmax(0,1fr)_150px_110px_90px_14px] gap-4 border-b border-line bg-surface-2 px-4 py-2">
          <span />
          <span className="eyebrow">{t("База")}</span>
          <span className="eyebrow">{t("Последний")}</span>
          <span className="eyebrow">{t("Хранится")}</span>
          <span className="eyebrow text-right">{t("Объём")}</span>
          <span />
        </div>
        {groups === null ? null : groups.length === 0 ? (
          <div className="px-4 py-10 text-center text-[12.5px] text-ink-3">{t("Дампов пока нет — они появятся после первого запуска")}</div>
        ) : (
          groups.map((g) => <Group key={g.db} g={g} open={open === g.db} onToggle={() => setOpen(open === g.db ? null : g.db)} />)
        )}
      </div>
    </div>
  );
}
