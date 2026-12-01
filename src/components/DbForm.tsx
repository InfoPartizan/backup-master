import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import type { DbConfig, DbEngine, DbProbe, Keep, Schedule } from '../lib/types';
import { bytes, engineLabel, plural } from '../lib/format';
import { Button, Callout, cx, Field, Segmented, Spinner } from './ui';
import { IAlert, ICheck } from './icons';

const PORT: Record<DbEngine, string> = { mysql: '3306', postgres: '5432' };

/** Sensible defaults for a fresh job when the SSH user is root. */
export function engineDefaults(engine: DbEngine): Partial<DbConfig> {
  return engine === 'postgres' ? { engine, osUser: 'postgres', user: '', host: '', port: '' } : { engine, osUser: '', user: '', host: '', port: '' };
}

export function DbForm({
  connectionId,
  jobId,
  value,
  onChange,
  pass,
  onPass,
  hasPassword,
}: {
  connectionId: string;
  jobId?: string;
  value: DbConfig;
  onChange: (v: DbConfig) => void;
  /** undefined keeps the stored password */
  pass: string | undefined;
  onPass: (v: string | undefined) => void;
  hasPassword?: boolean;
}) {
  const [probe, setProbe] = useState<DbProbe | null>(null);
  const [testing, setTesting] = useState(false);
  const [raw, setRaw] = useState(false);
  const set = (patch: Partial<DbConfig>) => onChange({ ...value, ...patch });

  useEffect(() => setProbe(null), [connectionId, value.engine]);

  const test = async () => {
    if (!connectionId) return;
    setTesting(true);
    setRaw(false);
    const r = await window.bm.testDb({ connectionId, jobId, db: value, pass });
    setTesting(false);
    setProbe(r);
  };

  const all = !value.databases.length;
  const listed = probe?.ok ? probe.databases || [] : [];
  const checked = (n: string) => (all ? !value.exclude.includes(n) : value.databases.includes(n));
  const toggle = (n: string) => {
    if (all) set({ exclude: value.exclude.includes(n) ? value.exclude.filter((x) => x !== n) : [...value.exclude, n] });
    else if (value.databases.includes(n)) value.databases.length > 1 && set({ databases: value.databases.filter((x) => x !== n) });
    else set({ databases: [...value.databases, n] });
  };
  const setMode = (m: 'all' | 'pick') => {
    if (m === 'all') set({ databases: [], exclude: [] });
    else if (listed.length) {
      const picked = listed.map((d) => d.name).filter((n) => !value.exclude.includes(n));
      set({ databases: picked.length ? picked : [listed[0].name], exclude: [] });
    }
  };
  const passPlaceholder = pass === '' && hasPassword ? t("будет удалён при сохранении") : hasPassword ? t("сохранён — оставьте пустым") : t("если нужен");

  return (
    <div className="space-y-5">
      <Segmented
        value={value.engine}
        onChange={(engine) => onChange({ ...value, ...engineDefaults(engine) })}
        options={(['mysql', 'postgres'] as DbEngine[]).map((e) => ({ value: e, label: engineLabel[e] }))}
      />
      <Callout>
        {value.engine === 'mysql'
          ? t("Под root пароль часто не нужен: MySQL и MariaDB пускают root через сокет, а панели (ISPmanager, Plesk, cPanel) хранят доступ в /root/.my.cnf — программа его подхватит.")
          : t("Обычно хватает системного пользователя postgres — тогда пароль не нужен. Если база требует пароль, укажите пользователя базы и пароль.")}
      </Callout>
      <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
        <Field label={t("Адрес базы на сервере")} hint={t("Пусто — локальная база через сокет")}>
          <input className="field mono" value={value.host} onChange={(e) => set({ host: e.target.value.trim() })} placeholder="localhost" spellCheck={false} />
        </Field>
        <Field label={t("Порт")}>
          <input className="field mono" value={value.port} onChange={(e) => set({ port: e.target.value.replace(/\D/g, '') })} placeholder={PORT[value.engine]} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Пользователь базы")}>
          <input className="field mono" value={value.user} onChange={(e) => set({ user: e.target.value.trim() })} placeholder={value.engine === 'mysql' ? t("root или из .my.cnf") : t("как системный")} spellCheck={false} autoComplete="off" />
        </Field>
        <Field
          label={t("Пароль базы")}
          aside={
            hasPassword && pass !== '' ? (
              <button type="button" className="text-[11.5px] text-ink-3 hover:text-err" onClick={() => onPass('')}>
                удалить
              </button>
            ) : null
          }
        >
          <input className="field mono" type="password" value={pass ?? ''} onChange={(e) => onPass(e.target.value || undefined)} placeholder={passPlaceholder} autoComplete="new-password" />
        </Field>
        <Field label={t("Запускать от пользователя системы")} className="col-span-2" hint={t("Через sudo без пароля или su, если вход под root. Пусто — от того, под кем вход по SSH.")}>
          <input className="field mono" value={value.osUser} onChange={(e) => set({ osUser: e.target.value.trim() })} placeholder={value.engine === 'postgres' ? 'postgres' : t("не нужно")} spellCheck={false} />
        </Field>
      </div>

      <div className="flex items-center gap-3">
        <Button onClick={test} disabled={testing || !connectionId} icon={testing ? <Spinner size={13} /> : undefined}>
          {testing ? t("Подключаюсь…") : probe?.ok ? t("Проверить ещё раз") : t("Проверить и показать базы")}
        </Button>
        {probe?.ok && (
          <span className="flex items-center gap-1.5 text-[12.5px] text-ok">
            <ICheck size={13} />
            {probe.version} · {listed.length} {plural(listed.length, t("база"), t("базы"), t("баз"))} · {probe.ms} мс
          </span>
        )}
      </div>
      {probe && !probe.ok && (
        <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
          <div>{probe.error}</div>
          {probe.raw && (
            <button type="button" className="mt-1.5 text-[12px] text-ink-3 hover:text-ink" onClick={() => setRaw(!raw)}>
              {raw ? t("Скрыть детали") : t("Технические детали")}
            </button>
          )}
          {raw && <pre className="mono selectable mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all text-[11px] text-ink-2">{probe.raw}</pre>}
        </Callout>
      )}

      <div>
        <div className="mb-2 flex items-center gap-3">
          <span className="text-[12.5px] font-medium text-ink-2">{t("Какие базы копировать")}</span>
          <Segmented
            size="sm"
            value={all ? 'all' : 'pick'}
            onChange={setMode}
            options={[
              { value: 'all', label: t("Все"), title: t("Новые базы тоже попадут в копию") },
              { value: 'pick', label: t("Только отмеченные") },
            ]}
          />
        </div>
        {listed.length > 0 ? (
          <ul className="max-h-[200px] overflow-y-auto rounded-xl border border-line bg-surface py-1">
            {listed.map((d) => (
              <li key={d.name}>
                <label className={cx('flex items-center gap-2.5 px-3 py-1.5 text-[12.5px] hover:bg-surface-2', !checked(d.name) && 'text-ink-3')}>
                  <input type="checkbox" className="accent-[var(--accent)]" checked={checked(d.name)} onChange={() => toggle(d.name)} />
                  <span className="mono min-w-0 flex-1 truncate">{d.name}</span>
                  <span className="num text-[11.5px] text-ink-3">{d.size == null ? '' : `≈ ${bytes(d.size)}`}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-line-2 px-3 py-3 text-[12px] text-ink-3">
            {all
              ? value.exclude.length
                ? `Все базы, кроме: ${value.exclude.join(', ')}. Новые базы тоже попадут в копию.`
                : t("Все базы на сервере, включая новые. Нажмите «Проверить», чтобы увидеть список и снять лишние.")
              : `Выбрано: ${value.databases.join(', ')}`}
          </div>
        )}
        {all && listed.length > 0 && <div className="mt-1.5 text-[12px] text-ink-3">{t("Базы, которые появятся позже, тоже будут копироваться.")}</div>}
      </div>
    </div>
  );
}

function Num({ value, onChange, max }: { value: number; onChange: (n: number) => void; max: number }) {
  return (
    <input
      className="field num h-8 w-[68px] text-right"
      inputMode="numeric"
      value={String(value)}
      onChange={(e) => onChange(Math.min(max, Number(e.target.value.replace(/\D/g, '')) || 0))}
    />
  );
}

/** Approximate dumps kept per database with this schedule and grid. */
export function keepCount(k: Keep, s: Schedule) {
  const perHour = s.kind === 'interval' ? 60 / Math.max(5, Number(s.every) || 60) : s.kind === 'manual' ? 0 : 1 / 24;
  return Math.max(1, Math.ceil(k.hours * perHour) + k.days + k.weeks);
}

export function KeepEditor({ value, onChange, schedule }: { value: Keep; onChange: (k: Keep) => void; schedule: Schedule }) {
  const set = (patch: Partial<Keep>) => onChange({ ...value, ...patch });
  const off = !value.hours && !value.days && !value.weeks;
  return (
    <div>
      <div className="divide-y divide-line rounded-xl border border-line bg-surface px-4">
        <div className="flex items-center justify-between gap-4 py-2.5 text-[12.5px]">
          <span className="text-ink-2">{t("Все дампы за последние")}</span>
          <span className="flex items-center gap-2">
            <Num value={value.hours} onChange={(hours) => set({ hours })} max={24 * 90} />
            <span className="w-[52px] text-ink-3">{plural(value.hours, t("час"), t("часа"), t("часов"))}</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 py-2.5 text-[12.5px]">
          <span className="text-ink-2">{t("Затем по одному в день")}</span>
          <span className="flex items-center gap-2">
            <Num value={value.days} onChange={(days) => set({ days })} max={3650} />
            <span className="w-[52px] text-ink-3">{plural(value.days, t("день"), t("дня"), t("дней"))}</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 py-2.5 text-[12.5px]">
          <span className="text-ink-2">{t("Затем по одному в неделю")}</span>
          <span className="flex items-center gap-2">
            <Num value={value.weeks} onChange={(weeks) => set({ weeks })} max={520} />
            <span className="w-[52px] text-ink-3">{plural(value.weeks, t("неделю"), t("недели"), t("недель"))}</span>
          </span>
        </div>
      </div>
      <div className="mt-2 text-[12px] text-ink-3">
        {off ? t("Нули везде — дампы не удаляются никогда.") : `Около ${keepCount(value, schedule)} дампов на каждую базу. Самый свежий дамп не удаляется никогда.`}
      </div>
    </div>
  );
}
