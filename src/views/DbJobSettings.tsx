import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import type { AppState, Connection, Job } from '../lib/types';
import { connLabel } from '../lib/format';
import { Button, cx, Field, Row, Select, Sheet, Toggle } from '../components/ui';
import { ScheduleEditor } from '../components/ScheduleEditor';
import { ConnectionForm } from '../components/ConnectionForm';
import { DbForm, KeepEditor } from '../components/DbForm';
import { IFolder } from '../components/icons';
import { NumberInput, Section } from './JobSettings';

const SECTIONS = [
  { id: 'main', label: t("Основное") },
  { id: 'db', label: t("База данных") },
  { id: 'schedule', label: t("Расписание") },
  { id: 'keep', label: t("Хранение") },
  { id: 'danger', label: t("Удаление") },
];

const comparable = (j: Job) => {
  const { lastRun: _a, updatedAt: _b, bisync: _c, ...rest } = j as Job & { updatedAt?: number };
  return JSON.stringify(rest);
};

export function DbJobSettings({ state, job, onDelete, onScroll }: { state: AppState; job: Job; onDelete: () => void; onScroll?: (el: HTMLElement) => void }) {
  const [draft, setDraft] = useState<Job>(() => structuredClone(job));
  const [pass, setPass] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editConn, setEditConn] = useState<Connection | null>(null);
  const [active, setActive] = useState('main');
  const scrollRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef(job);

  useEffect(() => {
    if (job.id !== baseRef.current.id || comparable(baseRef.current) === comparable(draft)) setDraft(structuredClone(job));
    baseRef.current = job;
  }, [job]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive((top.target as HTMLElement).dataset.section || 'main');
      },
      { root, rootMargin: '0px 0px -70% 0px' },
    );
    root.querySelectorAll('[data-section]').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  const dirty = comparable(draft) !== comparable(job) || pass !== undefined;
  const set = <K extends keyof Job>(k: K, v: Job[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const conn = state.connections.find((c) => c.id === draft.connectionId);
  const sshConns = state.connections.filter((c) => c.type === 'sftp');

  const save = async () => {
    setSaving(true);
    const res = await window.bm.saveJob({ ...draft, ...(pass !== undefined ? { dbPass: pass } : {}) });
    setSaving(false);
    setError(res.ok ? '' : res.error);
    if (res.ok) setPass(undefined);
  };

  const pickLocal = async () => {
    const p = await window.bm.pickFolder({ title: t("Куда сохранять дампы"), defaultPath: draft.localPath || undefined });
    if (p) set('localPath', p);
  };

  return (
    <div className="relative flex h-full min-h-0">
      <nav className="w-[168px] shrink-0 pr-6 pt-2">
        <ul className="sticky top-0 space-y-px">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => scrollRef.current?.querySelector(`#s-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className={cx('w-full rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition-colors', active === s.id ? 'bg-sunken/70 font-medium text-ink' : 'text-ink-3 hover:text-ink')}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div ref={scrollRef} onScroll={(e) => onScroll?.(e.currentTarget)} className="min-w-0 flex-1 space-y-6 overflow-y-auto pb-24 pr-2">
        <Section id="main" title={t("Основное")}>
          <div className="grid max-w-[720px] grid-cols-2 gap-4">
            <Field label={t("Название")}>
              <input className="field" value={draft.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label={t("Группа")} hint={t("Задания с одной группой собираются вместе в списке")}>
              <input className="field" value={draft.group} onChange={(e) => set('group', e.target.value)} placeholder={t("Без группы")} list="bm-groups-db" />
              <datalist id="bm-groups-db">
                {[...new Set(state.jobs.map((j) => j.group).filter(Boolean))].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </Field>
            <Field
              label={t("Сервер (SSH)")}
              className="col-span-2"
              aside={conn && <button type="button" className="text-[12px] text-ink-3 hover:text-accent" onClick={() => setEditConn(conn)}>{t("Настроить подключение")}</button>}
            >
              <Select
                value={draft.connectionId}
                onChange={(connectionId) => set('connectionId', connectionId)}
                options={[
                  ...(conn ? [] : [{ value: draft.connectionId, label: t("— подключение удалено —") }]),
                  ...sshConns.map((c) => ({ value: c.id, label: `${c.name || c.host} · ${connLabel(c)}` })),
                ]}
              />
            </Field>
            <Field label={t("Куда сохранять дампы")} className="col-span-2" hint={t("Внутри появится папка на каждую базу")}>
              <div className="flex gap-2">
                <input className="field mono" value={draft.localPath} onChange={(e) => set('localPath', e.target.value)} spellCheck={false} />
                <Button onClick={pickLocal} icon={<IFolder size={13} />}>
                  Выбрать
                </Button>
              </div>
            </Field>
          </div>
        </Section>

        <Section id="db" title={t("База данных")} desc={t("Дамп делается на самом сервере и сжимается там же, поэтому базе не нужен доступ из интернета. Пароль базы хранится зашифрованным и не попадает в командную строку сервера.")}>
          <div className="max-w-[720px]">
            <DbForm connectionId={draft.connectionId} jobId={job.id} value={draft.db} onChange={(db) => set('db', db)} pass={pass} onPass={setPass} hasPassword={job.hasDbPassword} />
          </div>
        </Section>

        <Section id="schedule" title={t("Расписание")} desc={t("Базы меняются постоянно — их стоит копировать чаще файлов, например каждый час или каждые 15 минут.")}>
          <div className="max-w-[720px]">
            <ScheduleEditor value={draft.schedule} onChange={(s) => set('schedule', s)} direction="download" />
            <div className="mt-4 divide-y divide-line border-t border-line">
              <Row title={t("Догонять пропущенный запуск")} desc={t("Если компьютер был выключен в назначенное время, дамп снимется вскоре после включения.")}>
                <Toggle checked={draft.catchUp} onChange={(v) => set('catchUp', v)} />
              </Row>
              <Row title={t("Запускать при старте программы")}>
                <Toggle checked={draft.runOnStart} onChange={(v) => set('runOnStart', v)} />
              </Row>
              <Row title={t("Повторов при обрыве связи")} desc={t("Ошибки логина и прав не повторяются — только сетевые сбои.")}>
                <NumberInput value={draft.perf.retries} onChange={(retries) => set('perf', { ...draft.perf, retries })} min={0} max={20} />
              </Row>
            </div>
          </div>
        </Section>

        <Section id="keep" title={t("Хранение")} desc={t("Сетка: свежие дампы хранятся все, старые прореживаются. Так всегда есть точка восстановления за последний час и при этом диск не забивается.")}>
          <div className="max-w-[720px]">
            <KeepEditor value={draft.keep} onChange={(keep) => set('keep', keep)} schedule={draft.schedule} />
          </div>
        </Section>

        <Section id="danger" title={t("Удаление")}>
          <div className="flex max-w-[720px] items-center gap-3">
            <Button variant="danger" onClick={onDelete}>
              Удалить задание
            </Button>
            <span className="text-[12px] text-ink-3">{t("Дампы на диске не удаляются, если не отметить это отдельно.")}</span>
          </div>
        </Section>
      </div>

      {dirty && (
        <div className="sheet-in absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-surface py-2 pl-4 pr-2 shadow-pop">
          <span className={cx('text-[12.5px]', error ? 'text-err' : 'text-ink-2')}>{error || t("Есть несохранённые изменения")}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(structuredClone(job));
              setPass(undefined);
              setError('');
            }}
          >
            Отменить
          </Button>
          <Button variant="primary" size="sm" onClick={save} disabled={saving}>
            Сохранить
          </Button>
        </div>
      )}

      <Sheet open={!!editConn} onClose={() => setEditConn(null)} title={t("Подключение")} width={620}>
        <div className="p-6">{editConn && <ConnectionForm initial={editConn} onSaved={() => setEditConn(null)} onCancel={() => setEditConn(null)} />}</div>
      </Sheet>
    </div>
  );
}
