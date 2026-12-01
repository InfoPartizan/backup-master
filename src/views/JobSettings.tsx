import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LOCAL, type AppState, type Connection, type Job } from '../lib/types';
import { connLabel, jobSources, protoLabel, remoteAbs } from '../lib/format';
import { Button, Chips, cx, Field, Row, Segmented, Select, Sheet, Toggle } from '../components/ui';
import { ChoiceCard } from '../components/JobWizard';
import { ScheduleEditor } from '../components/ScheduleEditor';
import { RemoteBrowser } from '../components/RemoteBrowser';
import { ConnectionForm } from '../components/ConnectionForm';
import { IBoth, IDown, IFolder, IUp } from '../components/icons';

const SECTIONS = [
  { id: 'main', label: t("Основное") },
  { id: 'mode', label: t("Режим") },
  { id: 'schedule', label: t("Расписание") },
  { id: 'filters', label: t("Фильтры") },
  { id: 'versions', label: t("Версии") },
  { id: 'compare', label: t("Сравнение") },
  { id: 'speed', label: t("Скорость и сеть") },
  { id: 'danger', label: t("Удаление") },
];

const EXCLUDE_PRESETS = [
  { label: t("логи"), value: '*.log' },
  { label: t("кэш"), value: 'cache/**' },
  { label: 'node_modules', value: 'node_modules/**' },
  { label: '.git', value: '.git/**' },
  { label: t("временные"), value: '*.tmp' },
  { label: t("сессии PHP"), value: 'sess_*' },
  { label: '.DS_Store', value: '.DS_Store' },
  { label: 'Thumbs.db', value: 'Thumbs.db' },
];

export function Section({ id, title, desc, children }: { id: string; title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section id={`s-${id}`} data-section={id} className="scroll-mt-4 border-b border-line pb-8 pt-2 last:border-0">
      <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h3>
      {desc && <p className="mt-1 max-w-[62ch] text-[12.5px] leading-snug text-ink-3">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function NumberInput({ value, onChange, min = 0, max = 999, width = 84, suffix }: { value: number; onChange: (n: number) => void; min?: number; max?: number; width?: number; suffix?: string }) {
  return (
    <span className="flex items-center gap-2">
      <input
        className="field num text-right"
        style={{ width }}
        value={String(value ?? '')}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''));
          onChange(Math.max(min, Math.min(max, isNaN(n) ? min : n)));
        }}
      />
      {suffix && <span className="text-[12px] text-ink-3">{suffix}</span>}
    </span>
  );
}

export function JobSettings({ state, job, onDelete, onScroll }: { state: AppState; job: Job; onDelete: () => void; onScroll?: (el: HTMLElement) => void }) {
  const [draft, setDraft] = useState<Job>(() => structuredClone(job));
  const [saving, setSaving] = useState(false);
  const [bwError, setBwError] = useState('');
  const [browse, setBrowse] = useState(false);
  const [browsePath, setBrowsePath] = useState(job.remotePath);
  const [picked, setPicked] = useState<string[]>([]);
  const [editConn, setEditConn] = useState<Connection | null>(null);
  const [active, setActive] = useState('main');
  const scrollRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef(job);

  useEffect(() => {
    if (job.id !== baseRef.current.id || JSON.stringify(baseRef.current) === JSON.stringify(draft)) {
      setDraft(structuredClone(job));
    }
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

  const dirty = JSON.stringify(stripMeta(draft)) !== JSON.stringify(stripMeta(job));
  const set = <K extends keyof Job>(k: K, v: Job[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setNested = <K extends 'filters' | 'versions' | 'perf' | 'safety' | 'bisync'>(k: K, patch: Partial<Job[K]>) => setDraft((d) => ({ ...d, [k]: { ...d[k], ...patch } }));
  const conn = state.connections.find((c) => c.id === draft.connectionId);
  const local = draft.connectionId === LOCAL;

  const pickSource = async () => {
    const p = await window.bm.pickFolder({ title: t("Что копировать"), defaultPath: draft.remotePath || undefined });
    if (p) set('remotePath', p);
  };

  const save = async () => {
    setSaving(true);
    const res = await window.bm.saveJob(draft);
    setSaving(false);
    setBwError(res.ok ? '' : res.error);
    if (!res.ok) document.getElementById('s-speed')?.scrollIntoView({ behavior: 'smooth' });
  };

  const pickLocal = async () => {
    const start = draft.localPath || state.settings.lastDir || undefined;
    const p = await window.bm.pickFolder({ defaultPath: start });
    if (!p) return;
    set('localPath', p);
    window.bm.saveSettings({ lastDir: p });
  };

  const duplicate = async () => {
    const { id: _id, lastRun: _lr, createdAt: _c, ...rest } = draft;
    await window.bm.saveJob({ ...rest, name: `${draft.name} (копия)` });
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
              <input className="field" value={draft.group} onChange={(e) => set('group', e.target.value)} placeholder={t("Без группы")} list="bm-groups" />
              <datalist id="bm-groups">
                {[...new Set(state.jobs.map((j) => j.group).filter(Boolean))].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </Field>
            <Field label={t("Откуда")} className="col-span-2" aside={conn && <button type="button" className="text-[12px] text-ink-3 hover:text-accent" onClick={() => setEditConn(conn)}>{t("Настроить подключение")}</button>}>
              <Select
                value={draft.connectionId}
                onChange={(v) => setDraft((d) => ({ ...d, connectionId: v, remotePath: (v === LOCAL) === (d.connectionId === LOCAL) ? d.remotePath : '', remotePaths: (v === LOCAL) === (d.connectionId === LOCAL) ? d.remotePaths : [], direction: v === LOCAL && d.direction === 'upload' ? 'download' : d.direction }))}
                options={[
                  ...(conn || local ? [] : [{ value: draft.connectionId, label: t("— подключение удалено —") }]),
                  { value: LOCAL, label: t("Этот компьютер · папка или диск") },
                  ...state.connections.map((c) => ({ value: c.id, label: `${c.name || c.host} · ${protoLabel(c)} · ${connLabel(c)}` })),
                ]}
              />
            </Field>
            {local ? (
              <Field label={t("Исходная папка")} className="col-span-2" hint={t("Папка или диск, которые копируем. Внешний диск должен быть подключён во время запуска.")}>
                <div className="flex gap-2">
                  <input className="field mono" value={draft.remotePath} onChange={(e) => set('remotePath', e.target.value)} spellCheck={false} />
                  <Button onClick={pickSource} icon={<IFolder size={13} />}>
                    Выбрать
                  </Button>
                </div>
              </Field>
            ) : (
              <Field label={t("Папки на сервере")} className="col-span-2" hint={t("Галочка «в копию» отмечает несколько папок. Они сохранятся в одну папку на компьютере, каждая своей папкой.")}>
                {jobSources(draft).length > 1 ? (
                  <div className="space-y-1.5">
                    {jobSources(draft).map((p) => (
                      <div key={p || '~'} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                        <span className="mono min-w-0 flex-1 truncate text-[12px]">{remoteAbs(conn, p)}</span>
                        <button
                          type="button"
                          className="text-[12px] text-ink-3 hover:text-err"
                          onClick={() => {
                            const next = jobSources(draft).filter((x) => x !== p);
                            setDraft((d) => ({ ...d, remotePath: next[0] || '', remotePaths: next.length > 1 ? next : [] }));
                          }}
                        >
                          Убрать
                        </button>
                      </div>
                    ))}
                    <Button
                      onClick={() => {
                        setBrowsePath(draft.remotePath);
                        setPicked(jobSources(draft));
                        setBrowse(true);
                      }}
                      disabled={!conn}
                    >
                      {t("Изменить")}
                    </Button>
                  </div>
                ) : (
                <div className="flex gap-2">
                  <input className="field mono" value={draft.remotePath} onChange={(e) => setDraft((d) => ({ ...d, remotePath: e.target.value, remotePaths: [] }))} placeholder={t("~ (домашняя папка)")} spellCheck={false} />
                  <Button
                    onClick={() => {
                      setBrowsePath(draft.remotePath);
                      setPicked([]);
                      setBrowse(true);
                    }}
                    disabled={!conn}
                  >
                    {t("Несколько папок")}
                  </Button>
                </div>
                )}
              </Field>
            )}
            <Field label={local ? t("Куда — папка копии") : t("Папка на компьютере")} className="col-span-2">
              <div className="flex gap-2">
                <input className="field mono" value={draft.localPath} onChange={(e) => set('localPath', e.target.value)} spellCheck={false} />
                <Button onClick={pickLocal} icon={<IFolder size={13} />}>
                  Выбрать
                </Button>
              </div>
            </Field>
          </div>
        </Section>

        <Section id="mode" title={t("Режим")}>
          <div className="flex max-w-[720px] gap-2">
            {local ? (
              <ChoiceCard active={draft.direction === 'download'} onClick={() => set('direction', 'download')} icon={<IDown size={15} />} title={t("Исходная → копия")} desc={t("Бэкап папки или диска в другое место")} />
            ) : (
              <>
                <ChoiceCard active={draft.direction === 'download'} onClick={() => set('direction', 'download')} icon={<IDown size={15} />} title={t("Сервер → компьютер")} desc={t("Бэкап к себе на диск")} />
                <ChoiceCard active={draft.direction === 'upload'} onClick={() => set('direction', 'upload')} icon={<IUp size={15} />} title={t("Компьютер → сервер")} desc={t("Выгрузка на сервер")} />
              </>
            )}
            <ChoiceCard active={draft.direction === 'bisync'} onClick={() => set('direction', 'bisync')} icon={<IBoth size={15} />} title={t("В обе стороны")} desc={t("Двусторонняя синхронизация")} />
          </div>
          <div className="mt-4 max-w-[720px] divide-y divide-line">
            {draft.direction !== 'bisync' ? (
              <Row title={t("Удалять в копии то, чего нет в источнике")} desc={draft.mirror ? t("Копия — точное зеркало источника.") : t("Сейчас удалённые в источнике файлы остаются в копии.")}>
                <Toggle checked={draft.mirror} onChange={(v) => set('mirror', v)} />
              </Row>
            ) : (
              <>
                <Row title={t("При конфликте")} desc={t("Файл изменили на обеих сторонах между запусками. Проигравшая версия не теряется — она сохраняется рядом с суффиксом .conflict.")}>
                  <Select
                    className="w-[220px]"
                    value={draft.bisync.conflict}
                    onChange={(conflict) => setNested('bisync', { conflict })}
                    options={[
                      { value: 'newer', label: t("Побеждает более новый") },
                      { value: 'larger', label: t("Побеждает более крупный") },
                      { value: 'path1', label: local ? t("Всегда копия") : t("Всегда компьютер") },
                      { value: 'path2', label: local ? t("Всегда исходная папка") : t("Всегда сервер") },
                      { value: 'none', label: t("Оставить обе версии") },
                    ]}
                  />
                </Row>
                <Row title={t("Пересобрать состояние")} desc={t("Первый запуск или после сбоя: сравнить обе стороны заново, ничего не удаляя.")}>
                  <Toggle checked={draft.bisync.needsResync} onChange={(needsResync) => setNested('bisync', { needsResync })} />
                </Row>
              </>
            )}
            <Row title={t("Стоп-кран на удаления")} desc={t("Остановить запуск, если нужно удалить больше файлов, чем указано. 0 — без ограничения. Спасает, если источник вдруг оказался пустым.")}>
              <NumberInput value={draft.safety.maxDelete} onChange={(maxDelete) => setNested('safety', { maxDelete })} max={1000000} suffix={t("файлов")} width={96} />
            </Row>
            <Row title={t("Лимит объёма за запуск")} desc={t("Например 50G. После лимита запуск завершится, остальное докачается в следующий раз.")}>
              <input className="field mono w-[96px] text-right" value={draft.safety.maxTransfer} onChange={(e) => setNested('safety', { maxTransfer: e.target.value.trim() })} placeholder={t("нет")} />
            </Row>
          </div>
        </Section>

        <Section id="schedule" title={t("Расписание")}>
          <div className="max-w-[720px]">
            <ScheduleEditor value={draft.schedule} onChange={(s) => set('schedule', s)} direction={draft.direction} localSource={local} />
            <div className="mt-4 divide-y divide-line border-t border-line">
              <Row title={t("Догонять пропущенный запуск")} desc={t("Если компьютер был выключен в назначенное время, задание запустится вскоре после включения.")}>
                <Toggle checked={draft.catchUp} onChange={(v) => set('catchUp', v)} />
              </Row>
              <Row title={t("Запускать при старте программы")}>
                <Toggle checked={draft.runOnStart} onChange={(v) => set('runOnStart', v)} />
              </Row>
            </div>
          </div>
        </Section>

        <Section id="filters" title={t("Фильтры")} desc={<>{t("Шаблоны:")} <span className="mono">*.log</span> {t("— все логи,")} <span className="mono">/tmp/**</span> {t("— папка tmp в корне,")} <span className="mono">cache/**</span> {t("— любая папка cache.")}</>}>
          <div className="max-w-[720px] space-y-5">
            <Field label={t("Не копировать")}>
              <Chips values={draft.filters.exclude} onChange={(exclude) => setNested('filters', { exclude })} placeholder={t("Введите шаблон и нажмите Enter")} suggestions={EXCLUDE_PRESETS} />
            </Field>
            <Field label={t("Копировать только")} hint={t("Если заполнено, всё остальное пропускается.")}>
              <Chips values={draft.filters.include} onChange={(include) => setNested('filters', { include })} placeholder={t("Например *.tar или backup/**")} />
            </Field>
            <div className="grid grid-cols-4 gap-3">
              <Field label={t("Размер от")}>
                <input className="field mono" value={draft.filters.minSize} onChange={(e) => setNested('filters', { minSize: e.target.value.trim() })} placeholder="—" />
              </Field>
              <Field label={t("Размер до")}>
                <input className="field mono" value={draft.filters.maxSize} onChange={(e) => setNested('filters', { maxSize: e.target.value.trim() })} placeholder={t("например 2G")} />
              </Field>
              <Field label={t("Не старше")}>
                <input className="field mono" value={draft.filters.maxAge} onChange={(e) => setNested('filters', { maxAge: e.target.value.trim() })} placeholder={t("например 30d")} />
              </Field>
              <Field label={t("Не новее")}>
                <input className="field mono" value={draft.filters.minAge} onChange={(e) => setNested('filters', { minAge: e.target.value.trim() })} placeholder={t("например 1h")} />
              </Field>
            </div>
            <div className="divide-y divide-line border-t border-line">
              <Row title={t("Пропускать скрытые файлы и папки")} desc={t("Всё, что начинается с точки: .git, .env, .cache.")}>
                <Toggle checked={draft.filters.skipHidden} onChange={(skipHidden) => setNested('filters', { skipHidden })} />
              </Row>
              <Row title={t("Пропускать папки с файлом-меткой")} desc={t("Положите в папку такой файл, и она не попадёт в копию.")}>
                <input className="field mono w-[160px]" value={draft.filters.excludeIfPresent} onChange={(e) => setNested('filters', { excludeIfPresent: e.target.value.trim() })} placeholder=".nobackup" />
              </Row>
            </div>
          </div>
        </Section>

        <Section id="versions" title={t("Версии")} desc={draft.direction === 'bisync' ? undefined : t("Перед тем как заменить или удалить файл в копии, программа переносит старый вариант в папку _versions с датой запуска. Так можно откатиться, если на сервере что-то испортили.")}>
          {draft.direction === 'bisync' ? (
            <p className="max-w-[720px] text-[12.5px] text-ink-3">{t("В двусторонней синхронизации вместо версий сохраняются копии конфликтующих файлов.")}</p>
          ) : (
            <div className="max-w-[720px]">
              <Segmented
                value={!draft.versions.enabled ? 'off' : draft.versions.keepDays > 0 ? 'days' : 'all'}
                onChange={(mode) => {
                  if (mode === 'all') setNested('versions', { enabled: true, keepDays: 0 });
                  if (mode === 'off') setNested('versions', { enabled: false });
                  if (mode === 'days') setNested('versions', { enabled: true, keepDays: draft.versions.keepDays > 0 ? draft.versions.keepDays : 30 });
                }}
                options={[
                  { value: 'all', label: t("Хранить все") },
                  { value: 'days', label: t("Срок") },
                  { value: 'off', label: t("Не хранить") },
                ]}
              />
              {draft.versions.enabled && draft.versions.keepDays > 0 && (
                <div className="mt-4">
                  <Row title={t("Сколько дней хранить")} desc={t("Старше этого срока удаляются при запуске.")}>
                    <NumberInput value={draft.versions.keepDays} min={1} onChange={(keepDays) => setNested('versions', { keepDays: Math.max(1, keepDays) })} max={3650} suffix={t("дней")} />
                  </Row>
                </div>
              )}
              {draft.versions.enabled && !draft.versions.keepDays && <p className="mt-3 text-[12.5px] text-ink-3">{t("Старые копии не удаляются.")}</p>}
              {!draft.versions.enabled && <p className="mt-3 text-[12.5px] text-ink-3">{t("Файл с тем же именем заменяется. В каждой папке из архивов остаётся только последняя загрузка — по дате файла, имя не важно. Остальные файлы не трогаются.")}</p>}
            </div>
          )}
        </Section>

        <Section id="compare" title={t("Сравнение")} desc={t("Как понять, что файл изменился и его надо скопировать заново.")}>
          <div className="max-w-[720px]">
            <Segmented
              value={draft.compare}
              onChange={(v) => set('compare', v)}
              options={[
                { value: 'modtime', label: t("Размер и дата") },
                { value: 'size', label: t("Только размер") },
                { value: 'checksum', label: t("Контрольная сумма") },
              ]}
            />
            <p className="mt-2 text-[12px] text-ink-3">
              {draft.compare === 'checksum'
                ? t("Самое точное, но медленнее: сервер считает MD5 каждого файла. Нужен SSH-доступ с md5sum.")
                : draft.compare === 'size'
                  ? t("Для FTP-серверов, которые неправильно отдают даты файлов.")
                  : t("Быстро и надёжно для большинства серверов.")}
            </p>
            <div className="mt-3 divide-y divide-line border-t border-line">
              <Row title={t("Не трогать файлы, которые новее в копии")} desc={t("Если файл в копии изменён позже, чем в источнике, он не будет перезаписан.")}>
                <Toggle checked={draft.skipNewerOnDest} onChange={(v) => set('skipNewerOnDest', v)} />
              </Row>
              <Row title={t("Копировать только новые файлы")} desc={t("Уже существующие файлы не проверяются и не обновляются. Удобно для архивов и бэкапов .tar.")}>
                <Toggle checked={draft.ignoreExisting} onChange={(v) => set('ignoreExisting', v)} />
              </Row>
            </div>
          </div>
        </Section>

        <Section id="speed" title={t("Скорость и сеть")}>
          <div className="max-w-[720px] divide-y divide-line">
            <Row title={t("Файлов одновременно")} desc={t("Больше — быстрее на множестве мелких файлов, но хостинг может ограничить подключения.")}>
              <NumberInput value={draft.perf.transfers} onChange={(transfers) => setNested('perf', { transfers })} min={1} max={64} />
            </Row>
            <Row title={t("Потоков на один большой файл")} desc={t("Большие архивы скачиваются частями параллельно.")}>
              <NumberInput value={draft.perf.multiThread} onChange={(multiThread) => setNested('perf', { multiThread })} min={0} max={32} />
            </Row>
            <Row title={t("Проверок одновременно")} desc={t("Сколько файлов сравнивать параллельно.")}>
              <NumberInput value={draft.perf.checkers} onChange={(checkers) => setNested('perf', { checkers })} min={1} max={64} />
            </Row>
            <Row
              title={t("Ограничение скорости")}
              desc={
                <>
                  Например <span className="mono">2M</span> {t("— 2 МБ/с. По времени суток:")} <span className="mono">08:00,1M 23:00,off</span> — днём медленно, ночью без ограничений. Пока идёт это задание, остальные тоже не превысят этот предел.
                  {bwError && <span className="mt-1 block text-err">{bwError}</span>}
                </>
              }
            >
              <input
                className={cx('field mono w-[200px]', bwError && 'border-err')}
                value={draft.perf.bwlimit}
                onChange={(e) => {
                  setBwError('');
                  setNested('perf', { bwlimit: e.target.value });
                }}
                placeholder={t("без ограничения")}
              />
            </Row>
            <Row title={t("Повторов при сбое")} desc={t("Если связь оборвалась, весь запуск повторится — уже скачанное не перекачивается.")}>
              <NumberInput value={draft.perf.retries} onChange={(retries) => setNested('perf', { retries })} min={0} max={20} />
            </Row>
            <Row title={t("Повторов одной операции")} desc={t("Сколько раз переспросить сервер при временной ошибке, прежде чем считать файл неудачным.")}>
              <NumberInput value={draft.perf.lowLevelRetries} onChange={(lowLevelRetries) => setNested('perf', { lowLevelRetries })} min={1} max={100} />
            </Row>
            <Row title={t("Таймаут простоя")} desc={t("Через сколько разорвать зависшее соединение: 30s, 5m.")}>
              <input className="field mono w-[96px] text-right" value={draft.perf.timeout} onChange={(e) => setNested('perf', { timeout: e.target.value.trim() })} />
            </Row>
          </div>
        </Section>

        <Section id="danger" title={t("Удаление")}>
          <div className="flex max-w-[720px] items-center gap-3">
            <Button onClick={duplicate}>{t("Дублировать")}</Button>
            <Button variant="danger" onClick={onDelete}>
              Удалить задание
            </Button>
            <span className="text-[12px] text-ink-3">{t("Файлы на диске и на сервере не удаляются.")}</span>
          </div>
        </Section>
      </div>

      {dirty && (
        <div className="sheet-in absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-surface py-2 pl-4 pr-2 shadow-pop">
          <span className="text-[12.5px] text-ink-2">{t("Есть несохранённые изменения")}</span>
          <Button variant="ghost" size="sm" onClick={() => setDraft(structuredClone(job))}>
            Отменить
          </Button>
          <Button variant="primary" size="sm" onClick={save} disabled={saving}>
            Сохранить
          </Button>
        </div>
      )}

      <Sheet
        open={browse}
        onClose={() => setBrowse(false)}
        title={t("Папки на сервере")}
        width={640}
        footer={
          <>
            <span className="mono min-w-0 flex-1 truncate text-[12px] text-ink-2">{picked.length > 1 ? `${picked.length} папки` : remoteAbs(conn, picked[0] || browsePath)}</span>
            <Button variant="ghost" onClick={() => setBrowse(false)}>
              Отмена
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const paths = picked.length ? picked : [browsePath];
                setDraft((d) => ({ ...d, remotePath: paths[0] || '', remotePaths: paths.length > 1 ? paths : [] }));
                setBrowse(false);
              }}
            >
              {picked.length > 1 ? t("Сохранить папки") : t("Выбрать эту папку")}
            </Button>
          </>
        }
      >
        <div className="p-5">{conn && browse && <RemoteBrowser connectionId={conn.id} value={browsePath} onChange={setBrowsePath} height={360} selected={picked} onToggle={(p) => setPicked((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))} />}</div>
      </Sheet>

      <Sheet open={!!editConn} onClose={() => setEditConn(null)} title={t("Подключение")} width={620}>
        <div className="p-6">{editConn && <ConnectionForm initial={editConn} onSaved={() => setEditConn(null)} onCancel={() => setEditConn(null)} />}</div>
      </Sheet>

    </div>
  );
}

function stripMeta(j: Job) {
  const { lastRun: _a, updatedAt: _b, bisync, ...rest } = j as Job & { updatedAt?: number };
  return { ...rest, bisync: { conflict: bisync?.conflict, needsResync: bisync?.needsResync } };
}
