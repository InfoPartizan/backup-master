import { t } from '../lib/i18n';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LOCAL, type AppState, type Connection, type DbConfig, type Direction, type Job, type Keep, type Schedule } from '../lib/types';
import { connLabel, dbScopeText, engineLabel, keepText, plural, protoLabel, remoteAbs, scheduleText } from '../lib/format';
import { Button, Callout, cx, Field, IconButton, Segmented, Sheet, Toggle } from './ui';
import { ConnectionForm } from './ConnectionForm';
import { RemoteBrowser } from './RemoteBrowser';
import { ScheduleEditor } from './ScheduleEditor';
import { DbForm, engineDefaults, KeepEditor } from './DbForm';
import { IBoth, ICheck, IDisk, IDown, IFolder, IPencil, IPlus, IServer, ITrash, IUp, IX } from './icons';

const STEPS = [t("Источник"), t("Папки"), t("Режим")];
const DB_STEPS = [t("Сервер"), t("База"), t("Расписание")];

function lastSegment(p: string) {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || '';
}

export function ChoiceCard({ active, onClick, icon, title, desc, tag }: { active: boolean; onClick: () => void; icon?: ReactNode; title: ReactNode; desc: ReactNode; tag?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'relative flex flex-1 flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-colors',
        active ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-2',
      )}
    >
      <div className="flex w-full items-center gap-2">
        {icon && <span className={cx(active ? 'text-accent' : 'text-ink-3')}>{icon}</span>}
        <span className="text-[13px] font-medium text-ink">{title}</span>
        {tag && <span className="ml-auto">{tag}</span>}
      </div>
      <span className="text-[12px] leading-snug text-ink-3">{desc}</span>
    </button>
  );
}

export function JobWizard({ state, onClose, onCreated }: { state: AppState; onClose: () => void; onCreated: (job: Job) => void }) {
  const [step, setStep] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<Job['kind']>('files');
  const [connId, setConnId] = useState<string>(state.connections[0]?.id || '');
  const [addingConn, setAddingConn] = useState(false);
  const [dropConn, setDropConn] = useState<Connection | null>(null);
  const conn = state.connections.find((c) => c.id === connId);
  const local = connId === LOCAL;
  const isDb = kind === 'db';
  const [dbCfg, setDbCfg] = useState<DbConfig>({ ...state.defaultJob.db, ...engineDefaults('mysql') } as DbConfig);
  const [dbPass, setDbPass] = useState<string | undefined>(undefined);
  const [keep, setKeep] = useState<Keep>(state.defaultJob.keep);
  const shownConns = isDb ? state.connections.filter((c) => c.type === 'sftp') : state.connections;

  const [remotePath, setRemotePath] = useState(conn?.startPath || '');
  const [picked, setPicked] = useState<string[]>([]);
  const [localBase, setLocalBase] = useState(state.settings.lastDir || '');
  const [subfolder, setSubfolder] = useState(true);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);

  const [direction, setDirection] = useState<Direction>('download');
  const [mirror, setMirror] = useState(false);
  const [versionMode, setVersionMode] = useState<'all' | 'days' | 'off'>('all');
  const [keepDays, setKeepDays] = useState(30);
  const [schedule, setSchedule] = useState<Schedule>({ ...state.defaultJob.schedule, kind: 'daily', time: '03:00' });
  const [runNow, setRunNow] = useState(true);
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [editConn, setEditConn] = useState<Connection | null>(null);
  const [error, setError] = useState('');

  const autoName = useMemo(() => {
    const base = conn?.name || conn?.host || '';
    if (isDb) return `${base} · ${dbCfg.databases.length === 1 ? dbCfg.databases[0] : dbCfg.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'}`;
    const paths = picked.length ? picked : [remotePath];
    const seg = paths.length > 1 ? '' : lastSegment(paths[0] || '');
    if (local) return seg ? `${seg} · копия` : '';
    if (paths.length > 1) return base ? `${base} · ${paths.length} папки` : `${paths.length} папки`;
    return seg && seg !== base ? `${base} · ${seg}` : base;
  }, [remotePath, picked, conn, local, isDb, dbCfg]);
  const finalName = (nameTouched ? name : autoName).trim() || t("Новая копия");
  const safeFolder = finalName.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s*·\s*/g, ' - ').trim();
  const sep = state.platform === 'win32' ? '\\' : '/';
  const localPath = localBase ? (subfolder ? `${localBase.replace(/[\\/]+$/, '')}${sep}${safeFolder}` : localBase) : '';

  const pickConn = (c: Connection) => {
    setConnId(c.id);
    setRemotePath(c.startPath || '');
    setPicked([]);
    setAddingConn(false);
    setEditConn(null);
  };

  const switchKind = (k: Job['kind']) => {
    setKind(k);
    if (k === 'db') {
      if (conn?.type !== 'sftp') setConnId(state.connections.find((c) => c.type === 'sftp')?.id || '');
      setSchedule({ ...state.defaultJob.schedule, kind: 'interval', every: 60 });
    } else {
      setSchedule({ ...state.defaultJob.schedule, kind: 'daily', time: '03:00' });
    }
  };

  const pickThisComputer = () => {
    if (!local) setRemotePath('');
    setConnId(LOCAL);
    setAddingConn(false);
    if (direction === 'upload') setDirection('download');
  };

  const pickLocal = async () => {
    const p = await window.bm.pickFolder({ title: t("Куда сохранять копии"), defaultPath: localBase || state.settings.lastDir || undefined });
    if (!p) return;
    setLocalBase(p);
    window.bm.saveSettings({ lastDir: p });
  };

  const pickSource = async () => {
    const p = await window.bm.pickFolder({ title: t("Что копировать"), defaultPath: remotePath || undefined });
    if (p) setRemotePath(p);
  };

  const advance = async () => {
    setError('');
    if (step === 0 && conn && !local) {
      setAdvancing(true);
      const r = await window.bm.testConnection({ id: conn.id });
      setAdvancing(false);
      if (!r.ok) {
        setError(r.error || t("Не удалось подключиться"));
        setEditConn(conn);
        setAddingConn(false);
        return;
      }
    }
    setStep(step + 1);
  };

  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [step]);

  const canNext = isDb
    ? step === 0
      ? conn?.type === 'sftp' && !addingConn && !editConn
      : step === 1
        ? !!localPath
        : true
    : step === 0
      ? (!!conn || local) && !addingConn && !editConn
      : step === 1
        ? !!localPath && (!local || !!remotePath)
        : true;

  const create = async () => {
    if (!conn && !local) return;
    setSaving(true);
    setError('');
    const res = await window.bm.saveJob(
      isDb
        ? {
            ...state.defaultJob,
            kind: 'db',
            name: finalName,
            connectionId: conn!.id,
            remotePath: '',
            localPath,
            direction: 'download',
            versions: { ...state.defaultJob.versions, enabled: false },
            db: dbCfg,
            keep,
            schedule,
            dbPass,
          }
        : {
            ...state.defaultJob,
            name: finalName,
            connectionId: local ? LOCAL : conn!.id,
            remotePath: (picked.length ? picked : [remotePath])[0] || '',
            remotePaths: picked.length > 1 ? picked : [],
            localPath,
            direction,
            mirror: direction === 'bisync' ? false : mirror,
            versions: { ...state.defaultJob.versions, enabled: direction === 'bisync' ? false : versionMode !== 'off', keepDays: versionMode === 'days' ? keepDays : 0 },
            schedule,
          },
    );
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (runNow) window.bm.runJob(res.job.id);
    onCreated(res.job);
  };

  const summary = (() => {
    if (!conn && !local) return '';
    const when = schedule.kind === 'manual' ? t("По кнопке") : scheduleText(schedule);
    if (isDb) return `${when} заходить на ${connLabel(conn)} по SSH и снимать дамп ${engineLabel[dbCfg.engine]} (${dbScopeText(dbCfg)}) в ${localPath}. Хранятся ${keepText(keep)}.`;
    const paths = picked.length ? picked : [remotePath];
    const from = local
      ? remotePath
      : paths.length > 1
        ? `${connLabel(conn)} (${paths.map((p) => remoteAbs(conn, p)).join(', ')})`
        : `${connLabel(conn)}:${remoteAbs(conn, paths[0] || '')}`;
    if (direction === 'bisync') return `${when} синхронизировать ${from} и ${localPath} в обе стороны. Изменения с любой стороны попадут на другую; при конфликте побеждает более новый файл.`;
    const verb = local ? `копировать ${from} в ${localPath}` : direction === 'download' ? `скачивать ${from} в ${localPath}` : `выгружать ${localPath} в ${from}`;
    const tail = mirror
      ? ` Файлы, удалённые в источнике, удалятся и в копии${versionMode !== 'off' ? t(", но сначала переедут в папку версий") : ''}.`
      : t(" Ничего не удаляется: удалённое в источнике остаётся в копии.");
    return `${when} ${verb}.${tail}`;
  })();

  const usedBy = dropConn ? state.jobs.filter((j) => j.connectionId === dropConn.id) : [];

  return (
    <>
    <Sheet open onClose={onClose} width={900} bare>
      <div className="flex h-[640px] max-h-[calc(100vh-48px)]">
        <div className="flex w-[210px] shrink-0 flex-col border-r border-line bg-chrome px-5 py-6">
          <div className="text-[15px] font-semibold tracking-[-0.01em]">{t("Новая копия")}</div>
          <div className="mt-1 text-[12px] leading-snug text-ink-3">{t("Три шага — и копии будут делаться сами.")}</div>
          <ol className="mt-8 space-y-1">
            {(isDb ? DB_STEPS : STEPS).map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  disabled={i > step && !canNext}
                  onClick={() => i < step && setStep(i)}
                  className={cx('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left', i === step ? 'text-ink' : i < step ? 'text-ink-2 hover:bg-sunken/60' : 'text-ink-3')}
                >
                  <span className={cx('mono flex h-6 w-6 items-center justify-center rounded-md border text-[11px]', i === step ? 'border-accent bg-accent text-accent-ink' : i < step ? 'border-line-2 text-ink-2' : 'border-line')}>
                    {i < step ? <ICheck size={12} /> : `0${i + 1}`}
                  </span>
                  <span className="text-[13px] font-medium">{s}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-auto">
            <Button variant="ghost" onClick={onClose} className="-ml-2">
              Отмена
            </Button>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-8 pt-6">
            <div>
              <div className="eyebrow">Шаг {step + 1} из 3</div>
              <div className="mt-1 text-[18px] font-semibold tracking-[-0.015em]">
                {isDb
                  ? step === 0
                    ? t("Сервер с базой данных")
                    : step === 1
                      ? t("База и куда сохранять дампы")
                      : t("Как часто и сколько хранить")
                  : step === 0
                    ? t("Откуда копируем")
                    : step === 1
                      ? t("Что и куда сохранять")
                      : t("Как и когда")}
              </div>
            </div>
            <IconButton label={t("Закрыть")} onClick={onClose}>
              <IX />
            </IconButton>
          </div>

          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
            {step === 0 && (
              <div className="space-y-4">
                {!addingConn && !editConn && (
                  <Segmented
                    value={kind}
                    onChange={switchKind}
                    options={[
                      { value: 'files', label: t("Файлы и папки") },
                      { value: 'db', label: t("База данных") },
                    ]}
                  />
                )}
                {!addingConn && !editConn && isDb && (
                  <Callout>
                    MySQL, MariaDB или PostgreSQL. Программа заходит на сервер по SSH и делает дамп прямо там, поэтому базе не нужен доступ из интернета. Подходит сервер, добавленный как SFTP.
                  </Callout>
                )}
                {!addingConn && !editConn && (
                  <div className="grid grid-cols-2 gap-2">
                    {!isDb && <button
                      type="button"
                      onClick={pickThisComputer}
                      className={cx('flex items-center gap-3 rounded-xl border p-3 text-left transition-colors', local ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-2')}
                    >
                      <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', local ? 'bg-accent text-accent-ink' : 'bg-sunken text-ink-2')}>
                        <IDisk size={16} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">{t("Этот компьютер")}</span>
                        <span className="block truncate text-[11.5px] text-ink-3">{t("Папка или диск, в том числе внешний")}</span>
                      </span>
                    </button>}
                    {shownConns.map((c) => (
                      <div
                        key={c.id}
                        className={cx('flex items-center rounded-xl border pr-1.5 transition-colors', connId === c.id ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-2')}
                      >
                        <button type="button" onClick={() => pickConn(c)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">
                          <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', connId === c.id ? 'bg-accent text-accent-ink' : 'bg-sunken text-ink-2')}>
                            <IServer size={16} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium">{c.name || c.host}</span>
                            <span className="mono block truncate text-[11.5px] text-ink-3">
                              {protoLabel(c)} · {connLabel(c)}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={t("Изменить сервер")}
                          title={t("Изменить сервер")}
                          onClick={() => {
                            setEditConn(c);
                            setAddingConn(false);
                            setConnId(c.id);
                          }}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink"
                        >
                          <IPencil size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label={t("Удалить сервер")}
                          title={t("Удалить сервер")}
                          onClick={() => setDropConn(c)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-err/10 hover:text-err"
                        >
                          <ITrash size={14} />
                        </button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setAddingConn(true)} className="flex items-center gap-3 rounded-xl border border-dashed border-line-2 p-3 text-left text-ink-2 hover:border-accent hover:text-accent">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sunken">
                        <IPlus size={16} />
                      </span>
                      <span className="text-[13px] font-medium">{shownConns.length ? t("Другой сервер") : isDb ? t("Сервер по SSH") : t("Сервер или хостинг")}</span>
                    </button>
                  </div>
                )}
                {(addingConn || editConn) && (
                  <ConnectionForm
                    initial={editConn || undefined}
                    submitLabel={t("Сохранить сервер")}
                    onCancel={() => {
                      setAddingConn(false);
                      setEditConn(null);
                    }}
                    onSaved={(c) => pickConn(c)}
                  />
                )}
                {step === 0 && error && <div className="text-[12.5px] text-err">{error}</div>}
              </div>
            )}

            {step === 1 && local && (
              <div className="space-y-6">
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <IDisk size={14} className="text-ink-3" />
                    <span className="text-[12.5px] font-medium text-ink-2">{t("Что копировать")}</span>
                  </div>
                  <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
                    <IFolder size={16} className={remotePath ? 'text-accent' : 'text-ink-3'} />
                    <span className={cx('mono min-w-0 flex-1 truncate text-[12px]', remotePath ? 'text-ink' : 'text-ink-3')}>{remotePath || t("Не выбрана")}</span>
                    <Button size="sm" onClick={pickSource}>
                      {remotePath ? t("Изменить") : t("Выбрать папку или диск")}
                    </Button>
                  </div>
                  <div className="mt-2 text-[12px] text-ink-3">{t("Внешний или сетевой диск должен быть подключён во время копирования — иначе запуск пропустится с понятной ошибкой.")}</div>
                </div>
              </div>
            )}

            {step === 1 && (conn || local) && (
              <div className={cx('space-y-6', local && 'mt-6')}>
                {isDb && conn && <DbForm connectionId={conn.id} value={dbCfg} onChange={setDbCfg} pass={dbPass} onPass={setDbPass} />}
                {conn && !isDb && <div>
                  <div className="mb-2 flex items-center gap-2">
                    <IServer size={14} className="text-ink-3" />
                    <span className="text-[12.5px] font-medium text-ink-2">{t("Папки на сервере")}</span>
                    <span className="mono ml-auto truncate text-[11.5px] text-ink-3">{connLabel(conn)}</span>
                  </div>
                  <RemoteBrowser
                    connectionId={conn.id}
                    value={remotePath}
                    onChange={setRemotePath}
                    height={230}
                    selected={picked}
                    onToggle={(p) => setPicked((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))}
                  />
                  <div className="mt-2 text-[12px] text-ink-3">
                    {picked.length > 1 ? (
                      <>
                        В одну папку на компьютере: {picked.map((p) => remoteAbs(conn, p)).join(' · ')}. Каждая ляжет отдельной папкой.
                      </>
                    ) : (
                      <>
                        Выбрано: <span className="mono text-ink">{remoteAbs(conn, picked[0] || remotePath)}</span>
                        {!picked.length && !remotePath && <span> {t("— домашняя папка")}</span>}
                        {picked.length === 1 && <span> {t("· отмечена одна папка")}</span>}
                      </>
                    )}
                  </div>
                  <div className="mt-1 text-[12px] text-ink-3">{t("Плюс справа добавляет папку в задание. Пока папка открывается, следующий клик не срабатывает.")}</div>
                </div>}
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <IDisk size={14} className="text-ink-3" />
                    <span className="text-[12.5px] font-medium text-ink-2">{isDb ? t("Куда сохранять дампы") : local ? t("Куда сохранять копию") : t("Папка на компьютере")}</span>
                  </div>
                  <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
                    <IFolder size={16} className={localBase ? 'text-accent' : 'text-ink-3'} />
                    <span className={cx('mono min-w-0 flex-1 truncate text-[12px]', localPath ? 'text-ink' : 'text-ink-3')}>{localPath || t("Не выбрана")}</span>
                    <Button size="sm" onClick={pickLocal}>
                      {localBase ? t("Изменить") : t("Выбрать папку")}
                    </Button>
                  </div>
                  {localBase && (
                    <label className="mt-2.5 flex items-center gap-2.5 text-[12.5px] text-ink-2">
                      <Toggle checked={subfolder} onChange={setSubfolder} />
                      Создать внутри отдельную папку «{safeFolder}»
                    </label>
                  )}
                </div>
                <Field label={t("Название задания")}>
                  <input
                    className="field"
                    value={nameTouched ? name : autoName}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameTouched(true);
                    }}
                    placeholder={t("Например, Сайт магазина")}
                  />
                </Field>
              </div>
            )}

            {step === 2 && isDb && (
              <div className="space-y-7">
                <section>
                  <div className="eyebrow mb-2.5">{t("Расписание")}</div>
                  <ScheduleEditor value={schedule} onChange={setSchedule} direction="download" />
                  <div className="mt-2 text-[12px] text-ink-3">{t("Базы меняются постоянно — их стоит копировать чаще файлов: каждый час или каждые 15 минут.")}</div>
                </section>
                <section>
                  <div className="eyebrow mb-2.5">{t("Сколько хранить")}</div>
                  <KeepEditor value={keep} onChange={setKeep} schedule={schedule} />
                </section>
                <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">{summary}</div>
                {error && <div className="text-[12.5px] text-err">{error}</div>}
              </div>
            )}

            {step === 2 && !isDb && (
              <div className="space-y-7">
                <section>
                  <div className="eyebrow mb-2.5">{t("Направление")}</div>
                  <div className="flex gap-2">
                    {local ? (
                      <ChoiceCard active={direction === 'download'} onClick={() => setDirection('download')} icon={<IDown size={15} />} title={t("Исходная → копия")} desc={t("Бэкап папки или диска в другое место.")} />
                    ) : (
                      <>
                        <ChoiceCard active={direction === 'download'} onClick={() => setDirection('download')} icon={<IDown size={15} />} title={t("Сервер → компьютер")} desc={t("Бэкап сайта или хостинга к себе на диск.")} />
                        <ChoiceCard active={direction === 'upload'} onClick={() => setDirection('upload')} icon={<IUp size={15} />} title={t("Компьютер → сервер")} desc={t("Выгрузка папки с компьютера на сервер.")} />
                      </>
                    )}
                    <ChoiceCard
                      active={direction === 'bisync'}
                      onClick={() => setDirection('bisync')}
                      icon={<IBoth size={15} />}
                      title={t("В обе стороны")}
                      desc={t("Изменения с любой стороны переносятся на другую.")}
                      tag={<span className="eyebrow rounded border border-line px-1 py-px text-[9.5px]">{t("бета")}</span>}
                    />
                  </div>
                </section>

                {direction !== 'bisync' && (
                  <section>
                    <div className="eyebrow mb-2.5">{t("Что делать с удалёнными файлами")}</div>
                    <div className="flex gap-2">
                      <ChoiceCard active={!mirror} onClick={() => setMirror(false)} title={t("Оставлять в копии")} desc={t("Удалили на источнике — в копии файл останется. Самый безопасный вариант.")} />
                      <ChoiceCard active={mirror} onClick={() => setMirror(true)} title={t("Удалять и в копии")} desc={versionMode === 'off' ? t("Точное зеркало источника. Удалённое стирается из копии.") : t("Точное зеркало источника. Удалённое уходит в папку версий.")} />
                    </div>
                    <div className="mt-4">
                      <div className="eyebrow mb-2.5">{t("Прежние версии")}</div>
                      <Segmented
                        value={versionMode}
                        onChange={setVersionMode}
                        options={[
                          { value: 'all', label: t("Хранить все") },
                          { value: 'days', label: t("Срок") },
                          { value: 'off', label: t("Не хранить") },
                        ]}
                      />
                      {versionMode === 'days' && (
                        <div className="mt-2.5 flex items-center gap-2 text-[12.5px] text-ink-2">
                          <input
                            className="field num h-7 w-16 text-center"
                            inputMode="numeric"
                            aria-label={t("Сколько дней хранить версии")}
                            value={String(keepDays)}
                            onChange={(e) => setKeepDays(Math.max(1, Math.min(3650, Number(e.target.value.replace(/\D/g, '')) || 1)))}
                          />
                          {plural(keepDays, t("день"), t("дня"), t("дней"))}
                          <span className="text-ink-3">{t("Старше этого срока удаляются при запуске.")}</span>
                        </div>
                      )}
                      {versionMode === 'all' && <p className="mt-2 text-[12px] text-ink-3">{t("Старые копии не удаляются.")}</p>}
                      {versionMode === 'off' && <p className="mt-2 text-[12px] text-ink-3">{t("Файл с тем же именем заменяется. В каждой папке из архивов остаётся только последняя загрузка — по дате файла, имя не важно. Остальные файлы не трогаются.")}</p>}
                    </div>
                  </section>
                )}

                <section>
                  <div className="eyebrow mb-2.5">{t("Расписание")}</div>
                  <ScheduleEditor value={schedule} onChange={setSchedule} direction={direction} localSource={local} />
                </section>

                <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">{summary}</div>
                {error && <div className="text-[12.5px] text-err">{error}</div>}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 border-t border-line px-8 py-3.5">
            {step > 0 && (
              <Button variant="ghost" onClick={() => setStep(step - 1)}>
                Назад
              </Button>
            )}
            <div className="flex-1" />
            {step === 2 && (
              <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
                <Toggle checked={runNow} onChange={setRunNow} /> Запустить сразу
              </label>
            )}
            {step === 0 && (addingConn || editConn) ? (
              <span className="text-[12px] text-ink-3">{t("Проверьте и сохраните сервер, чтобы продолжить")}</span>
            ) : step < 2 ? (
              <Button variant="primary" onClick={advance} disabled={!canNext || advancing}>
                {advancing ? t("Проверяю подключение…") : t("Дальше")}
              </Button>
            ) : (
              <Button variant="primary" onClick={create} disabled={saving}>
                {isDb ? t("Создать задание") : t("Создать копию")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Sheet>
    <Sheet
      open={!!dropConn}
      onClose={() => setDropConn(null)}
      title={usedBy.length ? t("Сначала удалите задания") : t("Удалить сервер?")}
      width={440}
      footer={
        <>
          <div className="flex-1" />
          <Button variant="ghost" onClick={() => setDropConn(null)}>
            {usedBy.length ? t("Понятно") : t("Отмена")}
          </Button>
          {!usedBy.length && (
            <Button
              variant="danger"
              onClick={async () => {
                if (!dropConn) return;
                const r = await window.bm.deleteConnection(dropConn.id);
                if (!r.ok) return;
                if (connId === dropConn.id) setConnId('');
                setDropConn(null);
              }}
            >
              Удалить
            </Button>
          )}
        </>
      }
    >
      {dropConn && (
        <div className="px-6 py-5 text-[13px] leading-relaxed text-ink-2">
          {usedBy.length ? (
            <>
              <p>«{dropConn.name || dropConn.host}» используется в заданиях. Сначала удалите их полностью:</p>
              <ul className="mt-2 list-disc pl-5 text-ink">
                {usedBy.map((j) => (
                  <li key={j.id}>{j.name}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>Из программы пропадут адрес, логин и пароль «{dropConn.name || dropConn.host}». Файлы на сервере и копии на диске останутся.</p>
          )}
        </div>
      )}
    </Sheet>
    </>
  );
}
