import { t } from '../lib/i18n';
import { useState } from 'react';
import type { Connection, ConnDraft, ConnType, TestResult } from '../lib/types';
import { bytes } from '../lib/format';
import { Button, Callout, cx, Disclosure, Field, Row, Segmented, Select, Spinner, Toggle } from './ui';
import { IAlert, ICheck, IEye, IEyeOff, IFolder, IKey, IShield } from './icons';

type Form = ConnDraft & { secret: NonNullable<ConnDraft['secret']> };

const blank = (): Form => ({
  type: 'sftp',
  name: '',
  host: '',
  port: '',
  user: '',
  auth: 'password',
  verifyHost: true,
  tls: 'explicit',
  vendor: 'other',
  url: '',
  startPath: '',
  secret: {},
});

const URL_RE = /^(sftp|ssh|ftp|ftps|ftpes|webdavs?|https?):\/\/(?:([^@:/]+)(?::([^@/]*))?@)?([^:/?#]+)(?::(\d+))?(\/[^?#]*)?/i;
const SHORT_RE = /^([^@\s/]+)@([^:\s/]+)(?::(\d+))?(\/\S*)?$/;

function parseAddress(raw: string): Partial<Form> | null {
  const s = raw.trim();
  const m = URL_RE.exec(s);
  if (m) {
    const scheme = m[1].toLowerCase();
    if (scheme.startsWith('webdav') || scheme.startsWith('http')) {
      return { type: 'webdav', url: s.replace(/^webdav/i, 'http'), user: m[2] ? decodeURIComponent(m[2]) : undefined };
    }
    const out: Partial<Form> = { host: m[4] };
    if (scheme === 'sftp' || scheme === 'ssh') out.type = 'sftp';
    else {
      out.type = 'ftp';
      out.tls = scheme === 'ftps' ? 'implicit' : scheme === 'ftpes' ? 'explicit' : 'none';
    }
    if (m[2]) out.user = decodeURIComponent(m[2]);
    if (m[3]) out.secret = { pass: decodeURIComponent(m[3]) };
    if (m[5]) out.port = m[5];
    if (m[6] && m[6] !== '/') out.startPath = m[6];
    return out;
  }
  const sm = SHORT_RE.exec(s);
  if (sm) return { user: sm[1], host: sm[2], port: sm[3] || '', startPath: sm[4] || '' };
  return null;
}

function defaultPort(f: Form) {
  if (f.type === 'sftp') return '22';
  if (f.type === 'ftp') return f.tls === 'implicit' ? '990' : '21';
  return '';
}

function PasswordInput({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input className="field pr-9" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} spellCheck={false} autoComplete="off" />
      <button type="button" onClick={() => setShow(!show)} className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-3 hover:text-ink" aria-label={show ? t("Скрыть") : t("Показать")}>
        {show ? <IEyeOff size={14} /> : <IEye size={14} />}
      </button>
    </div>
  );
}

export function ConnectionForm({
  initial,
  submitLabel = t("Сохранить"),
  onSaved,
  onCancel,
}: {
  initial?: Connection;
  submitLabel?: string;
  onSaved: (c: Connection, test: TestResult | null) => void;
  onCancel?: () => void;
}) {
  const [f, setF] = useState<Form>(() => {
    const base = initial ? { ...blank(), ...initial, secret: {} } : blank();
    if (base.type === 'sftp' && !base.user) base.user = 'root';
    return base;
  });
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [error, setError] = useState('');

  const set = (patch: Partial<Form>) => {
    setF((prev) => ({ ...prev, ...patch, secret: { ...prev.secret, ...(patch.secret || {}) } }));
    setTest(null);
  };

  const onHostInput = (v: string) => {
    const parsed = v.includes('://') || v.includes('@') ? parseAddress(v) : null;
    if (parsed) set(parsed);
    else set({ host: v.trim() });
  };

  const valid = f.type === 'webdav' ? /^https?:\/\//i.test(f.url || '') : !!f.host;

  const draft = (): ConnDraft & { startPath?: string } => {
    const d: ConnDraft = { ...f };
    if (d.type === 'sftp' && !d.user) d.user = 'root';
    if (!d.port) delete d.port;
    if (!d.name) d.name = f.type === 'webdav' ? (f.url || '').replace(/^https?:\/\//, '').split('/')[0] : f.host;
    return d;
  };

  const runTest = async () => {
    setTesting(true);
    setError('');
    try {
      const r = await window.bm.testConnection(draft());
      setTest(r);
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const d = draft();
      if (test?.ok) {
        if (test.hostKeys && f.verifyHost !== false) d.hostKeys = test.hostKeys;
        if (test.detected?.shellType) Object.assign(d, test.detected);
      }
      if (d.repin && !test?.ok) d.hostKeys = '';
      delete d.repin;
      const res = await window.bm.saveConnection(d);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onSaved(res.connection, test);
    } finally {
      setSaving(false);
    }
  };

  const pickKey = async () => {
    const file = await window.bm.pickFile({ title: t("Закрытый ключ SSH") });
    if (!file) return;
    try {
      const text = await window.bm.readKey(file);
      if (/PuTTY-User-Key-File/.test(text)) {
        setError(t("Это ключ PuTTY (.ppk). Откройте его в PuTTYgen и сохраните через Conversions → Export OpenSSH key."));
        return;
      }
      set({ secret: { keyPem: text }, keyFile: file });
    } catch (err) {
      setError(String(err));
    }
  };

  const keyLoaded = !!f.secret.keyPem || (!!initial?.hasKey && f.secret.keyPem === undefined);

  return (
    <div className="space-y-5">
      <Segmented<ConnType>
        value={f.type as ConnType}
        onChange={(type) => set({ type, port: '' })}
        className="w-full"
        options={[
          { value: 'sftp', label: 'SFTP / SSH' },
          { value: 'ftp', label: 'FTP' },
          { value: 'webdav', label: 'WebDAV' },
        ]}
      />

      {f.type === 'webdav' ? (
        <Field label={t("Адрес WebDAV")} hint={t("Например, https://cloud.example.ru/remote.php/dav/files/user")}>
          <input className="field mono" value={f.url} onChange={(e) => set({ url: e.target.value.trim() })} placeholder="https://" spellCheck={false} autoFocus />
        </Field>
      ) : (
        <div className="grid grid-cols-[1fr_96px] gap-3">
          <Field label={t("Сервер")} hint={t("IP или домен. Можно вставить целиком: sftp://root@1.2.3.4:22/backup")}>
            <input className="field mono" value={f.host} onChange={(e) => onHostInput(e.target.value)} placeholder="203.0.113.10" spellCheck={false} autoFocus={!initial} />
          </Field>
          <Field label={t("Порт")}>
            <input className="field mono num" value={f.port} onChange={(e) => set({ port: e.target.value.replace(/\D/g, '') })} placeholder={defaultPort(f)} />
          </Field>
        </div>
      )}

      {f.type === 'sftp' && (
        <Field label={t("Способ входа")}>
          <Segmented
            value={f.auth || 'password'}
            onChange={(auth) => set({ auth })}
            options={[
              { value: 'password', label: t("Пароль") },
              { value: 'key', label: t("Ключ SSH") },
              { value: 'agent', label: t("SSH-агент"), title: t("Ключи из ssh-agent / Pageant") },
            ]}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Логин")}>
          <input className="field mono" value={f.user} onChange={(e) => set({ user: e.target.value.trim() })} placeholder={f.type === 'ftp' ? 'anonymous' : 'root'} spellCheck={false} />
        </Field>
        {(f.type !== 'sftp' || f.auth === 'password') && (
          <Field label={t("Пароль")}>
            <PasswordInput value={f.secret.pass ?? ''} onChange={(pass) => set({ secret: { pass } })} placeholder={initial?.hasPassword ? t("сохранён — оставьте пустым") : ''} />
          </Field>
        )}
        {f.type === 'sftp' && f.auth !== 'password' && <div />}
      </div>

      {f.type === 'sftp' && (
        <div className="space-y-3">
          {f.auth === 'key' && (
            <div className="rounded-xl border border-line bg-surface p-3.5">
              <div className="flex items-center gap-3">
                <span className={cx('flex h-8 w-8 items-center justify-center rounded-lg', keyLoaded ? 'bg-ok/12 text-ok' : 'bg-sunken text-ink-3')}>
                  <IKey size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px]">{keyLoaded ? t("Ключ загружен") : t("Закрытый ключ не выбран")}</div>
                  <div className="mono truncate text-[11.5px] text-ink-3">{f.keyFile || (keyLoaded ? t("хранится зашифрованным") : 'OpenSSH: id_ed25519, id_rsa')}</div>
                </div>
                <Button size="sm" onClick={pickKey} icon={<IFolder size={13} />}>
                  Выбрать файл
                </Button>
              </div>
              <Disclosure title={t("Вставить ключ текстом")}>
                <textarea
                  className="field mono mt-1 h-24 text-[11px]"
                  value={f.secret.keyPem ?? ''}
                  onChange={(e) => set({ secret: { keyPem: e.target.value }, keyFile: '' })}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                  spellCheck={false}
                />
              </Disclosure>
              <Field label={t("Фраза-пароль ключа")} className="mt-2" hint={t("Если ключ без пароля — оставьте пустым")}>
                <PasswordInput value={f.secret.keyPass ?? ''} onChange={(keyPass) => set({ secret: { keyPass } })} placeholder={initial?.hasKeyPass ? t("сохранена") : ''} />
              </Field>
            </div>
          )}
        </div>
      )}

      {f.type === 'ftp' && f.tls === 'none' && (
        <Callout tone="warn" icon={<IAlert size={14} className="text-warn" />}>
          Без шифрования пароль и файлы идут по сети открытым текстом. Если хостинг поддерживает FTPS — включите его в разделе «Дополнительно».
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Название")} hint={t("Как подписать сервер в списке")}>
          <input className="field" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={f.host || t("Мой хостинг")} />
        </Field>
        <Field label={t("Начальная папка")} hint={t("Откуда открывать обзор")}>
          <input className="field mono" value={f.startPath} onChange={(e) => set({ startPath: e.target.value.trim() })} placeholder={f.type === 'sftp' ? '/var/www' : '/'} spellCheck={false} />
        </Field>
      </div>

      <div className="rounded-xl border border-line px-4">
        <Disclosure title={t("Дополнительно")} defaultOpen={false}>
          <div className="divide-y divide-line pr-1">
            {f.type === 'sftp' && (
              <>
                <Row title={t("Проверять ключ сервера")} desc={t("При первом подключении ключ запоминается. Если он потом изменится — копирование остановится, это защита от подмены сервера.")}>
                  <Toggle checked={f.verifyHost !== false} onChange={(verifyHost) => set({ verifyHost })} />
                </Row>
                {initial?.hostFingerprint && f.verifyHost !== false && (
                  <div className="flex items-center gap-3 py-3">
                    <IShield size={14} className="text-ok" />
                    <span className="mono min-w-0 flex-1 truncate text-[11.5px] text-ink-2">{initial.hostFingerprint}</span>
                    <Button size="sm" variant="ghost" onClick={() => set({ repin: true })} disabled={f.repin}>
                      {f.repin ? t("Будет сброшен") : t("Сбросить ключ")}
                    </Button>
                  </div>
                )}
                <Row title={t("Устаревшие шифры")} desc={t("Только для очень старых серверов, которые иначе не подключаются.")}>
                  <Toggle checked={!!f.insecureCipher} onChange={(insecureCipher) => set({ insecureCipher })} />
                </Row>
                <Row title={t("Не считать контрольные суммы на сервере")} desc={t("Если на хостинге нет md5sum или запрещён shell. Сравнение будет по размеру и дате.")}>
                  <Toggle checked={!!f.disableHashcheck} onChange={(disableHashcheck) => set({ disableHashcheck })} />
                </Row>
              </>
            )}
            {f.type === 'ftp' && (
              <>
                <Row title={t("Шифрование")}>
                  <Select
                    className="w-[220px]"
                    value={f.tls || 'none'}
                    onChange={(tls) => set({ tls })}
                    options={[
                      { value: 'explicit', label: t("Явное TLS (FTPES)") },
                      { value: 'implicit', label: t("Неявное TLS (FTPS, 990)") },
                      { value: 'none', label: t("Без шифрования") },
                    ]}
                  />
                </Row>
                {f.tls !== 'none' && (
                  <Row title={t("Не проверять сертификат")} desc={t("Для хостингов с самоподписанным сертификатом.")}>
                    <Toggle checked={!!f.skipCertCheck} onChange={(skipCertCheck) => set({ skipCertCheck })} />
                  </Row>
                )}
                <Row title={t("Кодировка имён не UTF-8")} desc={t("Если русские имена файлов отображаются кракозябрами.")}>
                  <Toggle checked={!!f.disableUtf8} onChange={(disableUtf8) => set({ disableUtf8 })} />
                </Row>
                <Row title={t("Показывать скрытые файлы")} desc={t("Файлы вроде .htaccess на серверах, которые прячут их по умолчанию.")}>
                  <Toggle checked={!!f.forceListHidden} onChange={(forceListHidden) => set({ forceListHidden })} />
                </Row>
                <Row title={t("Отключить EPSV")} desc={t("Помогает, если зависает получение списка файлов.")}>
                  <Toggle checked={!!f.disableEpsv} onChange={(disableEpsv) => set({ disableEpsv })} />
                </Row>
                <Row title={t("Отключить MLSD")} desc={t("Для старых FTP-серверов с неверными датами файлов.")}>
                  <Toggle checked={!!f.disableMlsd} onChange={(disableMlsd) => set({ disableMlsd })} />
                </Row>
              </>
            )}
            {f.type === 'webdav' && (
              <Row title={t("Сервис")}>
                <Select
                  className="w-[200px]"
                  value={f.vendor || 'other'}
                  onChange={(vendor) => set({ vendor })}
                  options={[
                    { value: 'nextcloud', label: 'Nextcloud' },
                    { value: 'owncloud', label: 'ownCloud' },
                    { value: 'sharepoint', label: 'SharePoint' },
                    { value: 'fastmail', label: 'Fastmail' },
                    { value: 'rclone', label: 'rclone serve' },
                    { value: 'other', label: t("Другой") },
                  ]}
                />
              </Row>
            )}
            {f.type !== 'webdav' && (
              <>
                <Row title={t("Подключений одновременно")} desc={t("Многие хостинги разрешают 3–8. Пусто — без ограничения.")}>
                  <input className="field num w-[84px] text-right" value={f.concurrency || ''} onChange={(e) => set({ concurrency: e.target.value.replace(/\D/g, '') })} placeholder={t("авто")} />
                </Row>
                <Row title={t("SOCKS5-прокси")} desc={t("host:port или user:pass@host:port")}>
                  <input className="field mono w-[200px]" value={f.socksProxy || ''} onChange={(e) => set({ socksProxy: e.target.value.trim() })} placeholder={t("не используется")} spellCheck={false} />
                </Row>
              </>
            )}
          </div>
        </Disclosure>
      </div>

      {test && (
        <div className="fade-in">
          {test.ok ? (
            <Callout tone="ok" icon={<ICheck size={14} className="text-ok" />}>
              <div className="font-medium">
                Подключено за <span className="num">{test.ms}</span> мс
              </div>
              <div className="mt-1 space-y-0.5 text-ink-2">
                {test.fingerprint && f.verifyHost !== false && (
                  <div className="flex items-center gap-1.5">
                    <IShield size={12} /> <span className="mono text-[11.5px]">{test.fingerprint}</span>
                  </div>
                )}
                {test.about?.total ? (
                  <div className="num">
                    Свободно {bytes(test.about.free)} из {bytes(test.about.total)}
                  </div>
                ) : null}
                {test.dirs && test.dirs.length > 0 && (
                  <div className="mono truncate text-[11.5px] text-ink-3">
                    {test.dirs.slice(0, 8).join('  ')}
                    {test.dirs.length > 8 ? '  …' : ''}
                  </div>
                )}
              </div>
            </Callout>
          ) : (
            <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
              <div className="font-medium">{test.error}</div>
              {test.raw && (
                <button type="button" className="mt-1 text-[12px] text-ink-3 underline-offset-2 hover:underline" onClick={() => setShowRaw(!showRaw)}>
                  {showRaw ? t("Скрыть подробности") : t("Подробности")}
                </button>
              )}
              {showRaw && <pre className="mono selectable mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all text-[11px] text-ink-2">{test.raw}</pre>}
            </Callout>
          )}
        </div>
      )}
      {error && (
        <Callout tone="err" icon={<IAlert size={14} className="text-err" />}>
          {error}
        </Callout>
      )}

      <div className="flex items-center gap-2 pt-1">
        <Button onClick={runTest} disabled={!valid || testing} icon={testing ? <Spinner size={13} /> : undefined}>
          {testing ? t("Проверяю…") : t("Проверить")}
        </Button>
        <div className="flex-1" />
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Отмена
          </Button>
        )}
        <Button variant="primary" onClick={save} disabled={!valid || saving || (test !== null && !test.ok)}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
