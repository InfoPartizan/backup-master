import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { AppState, Connection, LogEntry } from '../lib/types';
import { connLabel, protoLabel, stamp } from '../lib/format';
import { resolveTheme } from '../lib/state';
import { Button, cx, IconButton, Row, Segmented, Select, Sheet, Toggle } from '../components/ui';
import { ConnectionForm } from '../components/ConnectionForm';
import { IArrowLeft, IGear, IInfo, IPlug, IPlus, IServer, IShield, ITerminal, ITrash, IX, IGauge } from '../components/icons';

export type SettingsTab = 'general' | 'speed' | 'connections' | 'log' | 'about';

const TABS: { id: SettingsTab; label: string; icon: typeof IGear }[] = [
  { id: 'general', label: 'Общие', icon: IGear },
  { id: 'speed', label: 'Скорость', icon: IGauge },
  { id: 'connections', label: 'Подключения', icon: IPlug },
  { id: 'log', label: 'Журнал', icon: ITerminal },
  { id: 'about', label: 'О программе', icon: IInfo },
];

function Connections({ state }: { state: AppState }) {
  const [edit, setEdit] = useState<Connection | 'new' | null>(null);
  const [error, setError] = useState('');
  const [drop, setDrop] = useState<Connection | null>(null);
  const usedBy = drop ? state.jobs.filter((j) => j.connectionId === drop.id) : [];

  if (edit) {
    return (
      <div>
        <button type="button" onClick={() => setEdit(null)} className="mb-4 flex items-center gap-1.5 text-[12.5px] text-ink-3 hover:text-ink">
          <IArrowLeft size={13} /> Все подключения
        </button>
        <ConnectionForm initial={edit === 'new' ? undefined : edit} onSaved={() => setEdit(null)} onCancel={() => setEdit(null)} />
      </div>
    );
  }
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-[12.5px] text-ink-3">{t("Одно подключение можно использовать в нескольких заданиях.")}</p>
        <Button size="sm" icon={<IPlus size={13} />} onClick={() => setEdit('new')}>
          Добавить
        </Button>
      </div>
      {state.connections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-2 px-4 py-8 text-center text-[12.5px] text-ink-3">{t("Подключений пока нет")}</div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {state.connections.map((c) => {
            const n = state.jobs.filter((j) => j.connectionId === c.id).length;
            return (
              <li key={c.id} className="group flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sunken text-ink-2">
                  <IServer size={15} />
                </span>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEdit(c)}>
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    {c.name || c.host}
                    {c.hostFingerprint && <IShield size={12} className="text-ok" />}
                  </div>
                  <div className="mono truncate text-[11.5px] text-ink-3">
                    {protoLabel(c)} · {connLabel(c)} · {n ? `${n} зад.` : t("не используется")}
                  </div>
                </button>
                <IconButton label={t("Удалить")} className="opacity-0 group-hover:opacity-100" onClick={() => setDrop(c)}>
                  <ITrash size={14} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      {error && <div className="mt-3 text-[12.5px] text-err">{error}</div>}
      <Sheet
        open={!!drop}
        onClose={() => setDrop(null)}
        title={usedBy.length ? t("Сначала удалите задания") : t("Удалить сервер?")}
        width={440}
        footer={
          <>
            <div className="flex-1" />
            <Button variant="ghost" onClick={() => setDrop(null)}>
              {usedBy.length ? t("Понятно") : t("Отмена")}
            </Button>
            {!usedBy.length && drop && (
              <Button
                variant="danger"
                onClick={async () => {
                  const r = await window.bm.deleteConnection(drop.id);
                  if (!r.ok) setError(r.error);
                  setDrop(null);
                }}
              >
                Удалить
              </Button>
            )}
          </>
        }
      >
        {drop && (
          <div className="px-6 py-5 text-[13px] leading-relaxed text-ink-2">
            {usedBy.length ? (
              <>
                <p>«{drop.name || drop.host}» используется в заданиях. Сначала удалите их полностью:</p>
                <ul className="mt-2 list-disc pl-5 text-ink">
                  {usedBy.map((j) => (
                    <li key={j.id}>{j.name}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Из программы пропадут адрес, логин и пароль «{drop.name || drop.host}». Файлы на сервере и копии на диске останутся.</p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Log() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [onlyProblems, setOnlyProblems] = useState(false);
  useEffect(() => {
    const load = () => window.bm.engineLogs().then(setLogs);
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);
  const shown = (onlyProblems ? logs.filter((l) => /error|warn|critical/i.test(l.level)) : logs).slice(-500).reverse();
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center gap-3">
        <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
          <Toggle checked={onlyProblems} onChange={setOnlyProblems} /> Только ошибки
        </label>
        <div className="flex-1" />
        <Button size="sm" onClick={() => navigator.clipboard.writeText(logs.map((l) => `${l.t} ${l.level.toUpperCase()} ${l.object ? `${l.object}: ` : ''}${l.msg}`).join('\n'))}>
          Скопировать всё
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line bg-sunken/40 p-2">
        {shown.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-ink-3">{t("Записей нет")}</div>
        ) : (
          shown.map((l, i) => (
            <div key={i} className="mono selectable grid grid-cols-[118px_52px_minmax(0,1fr)] gap-2 px-1.5 py-[3px] text-[11px] leading-snug">
              <span className="text-ink-3">{stamp(l.t).slice(0, 16).replace(/^\d\d\.\d\d\.\d{4} /, '')}</span>
              <span className={cx(/error|critical/i.test(l.level) ? 'text-err' : /warn/i.test(l.level) ? 'text-warn' : 'text-ink-3')}>{l.level}</span>
              <span className="break-all text-ink-2">
                {l.object && <span className="text-ink-3">{l.object}: </span>}
                {l.msg}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function VersionRow({ version }: { version: string }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    setNote('');
    const found = await window.bm.updateCheck();
    if (!found || !('version' in found)) {
      setNote(t("Это последняя версия"));
      setBusy(false);
      return;
    }
    localStorage.removeItem('bm-update-dismissed');
    window.dispatchEvent(new Event('bm-update-open'));
    const r = await window.bm.updateInstall();
    setBusy(false);
    if (!r.ok) setNote(r.error || t("Не удалось скачать обновление"));
  };
  return (
    <Row title={t("Версия программы")} desc={note || t("Нажмите на номер — программа проверит, есть ли новее, и скачает установщик.")}>
      <button type="button" className="mono text-ink-2 hover:text-accent disabled:opacity-50" disabled={busy} onClick={check}>
        {busy ? t("Проверяю…") : version}
      </button>
    </Row>
  );
}

export function AppSettings({ state, tab, onTab, onClose }: { state: AppState; tab: SettingsTab; onTab: (t: SettingsTab) => void; onClose: () => void }) {
  const s = state.settings;
  const save = (patch: Partial<typeof s>) => window.bm.saveSettings(patch);
  const [bw, setBw] = useState(s.bwlimit);
  const [bwError, setBwError] = useState('');

  return (
    <Sheet open onClose={onClose} width={860} bare>
      <div className="flex h-[600px] max-h-[calc(100vh-48px)]">
        <div className="w-[200px] shrink-0 border-r border-line bg-chrome px-3 py-5">
          <div className="px-2.5 pb-4 text-[15px] font-semibold tracking-[-0.01em]">{t("Настройки")}</div>
          <ul className="space-y-px">
            {TABS.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => onTab(item.id)} className={cx('flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px]', tab === item.id ? 'bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--line)]' : 'text-ink-2 hover:bg-sunken/60')}>
                  <item.icon size={14} className={tab === item.id ? 'text-accent' : 'text-ink-3'} />
                  {t(item.label)}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between px-7">
            <div className="text-[15px] font-semibold tracking-[-0.01em]">{t(TABS.find((item) => item.id === tab)?.label || '')}</div>
            <IconButton label={t("Закрыть")} onClick={onClose}>
              <IX />
            </IconButton>
          </div>
          <div className={cx('min-h-0 flex-1 px-7 pb-7', tab === 'log' ? 'flex flex-col' : 'overflow-y-auto')}>
            {tab === 'general' && (
              <div className="divide-y divide-line">
                <Row title={t("Оформление")}>
                  <Segmented
                    value={resolveTheme(s.theme)}
                    onChange={(theme) => save({ theme })}
                    options={[
                      { value: 'light', label: t("Светлое") },
                      { value: 'dark', label: t("Тёмное") },
                    ]}
                  />
                </Row>
                <Row title={t("Работать в фоне после закрытия окна")} desc={t("Расписание срабатывает, только пока программа запущена. Значок остаётся в трее (на Mac — в строке меню).")}>
                  <Toggle checked={s.closeToTray} onChange={(closeToTray) => save({ closeToTray })} />
                </Row>
                <Row title={t("Запускать вместе с системой")} desc={t("Программа стартует свёрнутой и выполняет задания по расписанию.")}>
                  <Toggle checked={s.openAtLogin} onChange={(openAtLogin) => save({ openAtLogin })} />
                </Row>
                <Row title={t("Уведомления")}>
                  <Select
                    className="w-[220px]"
                    value={s.notify}
                    onChange={(notify) => save({ notify })}
                    options={[
                      { value: 'errors', label: t("Только об ошибках") },
                      { value: 'all', label: t("О каждом запуске") },
                      { value: 'off', label: t("Не показывать") },
                    ]}
                  />
                </Row>
                <Row title={t("Расписание на паузе")} desc={t("Задания запускаются только вручную. То же, что кнопка «Авто» в шапке.")}>
                  <Toggle checked={s.paused} onChange={(paused) => save({ paused })} />
                </Row>
              </div>
            )}
            {tab === 'speed' && (
              <div className="divide-y divide-line">
                <Row title={t("Заданий одновременно")} desc={t("Остальные ждут в очереди. Для слабого канала лучше 1.")}>
                  <Select
                    className="w-[90px]"
                    value={String(s.maxParallel)}
                    onChange={(v) => save({ maxParallel: Number(v) })}
                    options={['1', '2', '3', '4', '6'].map((v) => ({ value: v, label: v }))}
                  />
                </Row>
                <Row
                  title={t("Общее ограничение скорости")}
                  desc={
                    <>
                      На все задания сразу. <span className="mono">5M</span> {t("— 5 МБ/с,")} <span className="mono">1M:5M</span> {t("— выгрузка 1, скачивание 5. По времени суток:")} <span className="mono">08:00,2M 22:00,off</span>. Пусто — без ограничения.
                      {bwError && <span className="mt-1 block text-err">{bwError}</span>}
                    </>
                  }
                >
                  <input
                    className={cx('field mono w-[200px]', bwError && 'border-err')}
                    value={bw}
                    onChange={(e) => {
                      setBw(e.target.value);
                      setBwError('');
                    }}
                    onBlur={async () => {
                      if (bw.trim() === s.bwlimit) return;
                      const res = (await save({ bwlimit: bw.trim() })) as unknown as { ok?: boolean; error?: string };
                      if (res.ok === false) setBwError(res.error || t("Не понял значение"));
                    }}
                    placeholder={t("без ограничения")}
                  />
                </Row>
              </div>
            )}
            {tab === 'connections' && <Connections state={state} />}
            {tab === 'log' && <Log />}
            {tab === 'about' && (
              <div className="divide-y divide-line">
                <VersionRow version={state.version} />
                <Row title={t("Движок передачи")} desc={t("rclone — открытый движок синхронизации (лицензия MIT).")}>
                  <Button size="sm" onClick={() => window.bm.openExternal('https://rclone.org')}>rclone.org</Button>
                </Row>
                <Row title="Official builds" desc="Signed installers for macOS, Windows and Linux, with updates and support.">
                  <Button size="sm" onClick={() => window.bm.openExternal('https://backup-master.ru/download/')}>backup-master.ru</Button>
                </Row>
                <Row title={t("Папка с настройками")} desc={<span className="mono break-all">{state.dataDir}</span>}>
                  <Button size="sm" onClick={() => window.bm.openPath(state.dataDir)}>
                    Открыть
                  </Button>
                </Row>
                <Row title={t("Выйти из программы")} desc={t("Остановит задания по расписанию до следующего запуска.")}>
                  <Button size="sm" variant="danger" onClick={() => window.bm.quit()}>
                    Выйти
                  </Button>
                </Row>
              </div>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
