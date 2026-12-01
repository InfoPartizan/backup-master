import { getLang, t } from './i18n';
import { LOCAL, type Connection, type DbConfig, type DbEngine, type Job, type Keep, type Progress, type Schedule } from './types';

export const isLocalJob = (job: Pick<Job, 'connectionId'>) => job.connectionId === LOCAL;
export const isDbJob = (job: Pick<Job, 'kind'>) => job.kind === 'db';
/** Extra files leave the copy only when mirror is on. Versions never delete them. */
export const dropsExtras = (job: Pick<Job, 'direction' | 'mirror'>) => job.direction !== 'bisync' && !!job.mirror;

/**
 * Percent of files already found. Null when that queue is copied and nothing is moving:
 * the walk is still going, so a full bar would say the job is done.
 */
export function transferPct(p?: Pick<Progress, 'bytes' | 'totalBytes' | 'speed' | 'transfers' | 'totalTransfers' | 'transferring'>): number | null {
  if (!p?.totalBytes) return null;
  const ratio = p.bytes / p.totalBytes;
  const backlog = p.totalTransfers > p.transfers || ratio < 0.995;
  const moving = p.transferring.length > 0 || p.speed >= 1024;
  if (!backlog && !moving) return null;
  return Math.min(99, Math.max(0, ratio * 100));
}

export const engineLabel: Record<DbEngine, string> = { mysql: 'MySQL / MariaDB', postgres: 'PostgreSQL' };

export function dbScopeText(db: DbConfig) {
  const en = getLang() === 'en';
  if (db.databases.length === 1) return en ? `database ${db.databases[0]}` : `база ${db.databases[0]}`;
  if (db.databases.length) return `${db.databases.length} ${plural(db.databases.length, t("база"), t("базы"), t("баз"))}`;
  if (db.exclude.length) return en ? `all databases except ${db.exclude.length}` : `все базы, кроме ${db.exclude.length}`;
  return t("все базы");
}

/** Where the dump tool connects, as seen from the server. */
export const dbTarget = (db: DbConfig) => `${db.user ? `${db.user}@` : ''}${db.host || 'localhost'}${db.port ? `:${db.port}` : ''}`;

export function keepText(k: Keep) {
  const parts = [];
  const en = getLang() === 'en';
  if (k.hours) parts.push(en ? `all for ${k.hours} ${plural(k.hours, 'hour', 'hours', 'hours')}` : `все за ${k.hours} ${plural(k.hours, t("час"), t("часа"), t("часов"))}`);
  if (k.days) parts.push(en ? `one per day for ${k.days} ${plural(k.days, 'day', 'days', 'days')}` : `по одной в день ${k.days} ${plural(k.days, t("день"), t("дня"), t("дней"))}`);
  if (k.weeks) parts.push(en ? `one per week for ${k.weeks} ${plural(k.weeks, 'week', 'weeks', 'weeks')}` : `по одной в неделю ${k.weeks} ${plural(k.weeks, t("неделю"), t("недели"), t("недель"))}`);
  return parts.length ? parts.join(en ? ', then ' : t(", затем ")) : t("все дампы, без удаления");
}

export const keepShort = (k: Keep) => {
  const en = getLang() === 'en';
  return k.hours || k.days || k.weeks
    ? [k.hours && `${k.hours} ${en ? 'h' : 'ч'}`, k.days && `${k.days} ${en ? 'd' : 'дн'}`, k.weeks && `${k.weeks} ${en ? 'w' : 'нед'}`].filter(Boolean).join(' · ')
    : t("всё");
};

export function plural(n: number, one: string, few: string, many: string) {
  if (getLang() === 'en') return Math.abs(n) === 1 ? one : many;
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const units = () => [t("Б"), t("КБ"), t("МБ"), t("ГБ"), t("ТБ")];
export function bytes(n: number | undefined | null, digits = 1) {
  if (!n || n < 0) return t("0 Б");
  const list = units();
  let i = 0;
  let v = n;
  while (v >= 1024 && i < list.length - 1) {
    v /= 1024;
    i += 1;
  }
  const d = i === 0 ? 0 : v >= 100 ? 0 : digits;
  const num = v.toFixed(d);
  return `${getLang() === 'en' ? num : num.replace('.', ',')} ${list[i]}`;
}

export const speed = (n: number) => `${bytes(n)}${getLang() === 'en' ? '/s' : '/с'}`;

export function duration(sec: number | null | undefined) {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const en = getLang() === 'en';
  if (s < 60) return `${s} ${en ? 's' : 'с'}`;
  const m = Math.floor(s / 60);
  if (m < 60) return en ? `${m} min${s % 60 && m < 10 ? ` ${s % 60} s` : ''}` : `${m} мин${s % 60 && m < 10 ? ` ${s % 60} с` : ''}`;
  const h = Math.floor(m / 60);
  return en ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${h} ч${m % 60 ? ` ${m % 60} мин` : ''}`;
}

const months = () => [t("янв"), t("фев"), t("мар"), t("апр"), t("мая"), t("июн"), t("июл"), t("авг"), t("сен"), t("окт"), t("ноя"), t("дек")];
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function dayDiff(a: Date, b: Date) {
  const x = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const y = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((x - y) / 86400000);
}

/** t("сегодня в 03:10"), t("вчера в 16:00"), t("12 окт в 03:00") */
export function when(ts: number | string | undefined | null) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const diff = dayDiff(d, now);
  const en = getLang() === 'en';
  if (diff === 0) return en ? `today at ${clock(d)}` : `сегодня в ${clock(d)}`;
  if (diff === -1) return en ? `yesterday at ${clock(d)}` : `вчера в ${clock(d)}`;
  if (diff === 1) return en ? `tomorrow at ${clock(d)}` : `завтра в ${clock(d)}`;
  const year = d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : '';
  return en ? `${months()[d.getMonth()]} ${d.getDate()}${year} at ${clock(d)}` : `${d.getDate()} ${months()[d.getMonth()]}${year} в ${clock(d)}`;
}

export function ago(ts: number | undefined | null) {
  if (!ts) return '';
  const s = (Date.now() - ts) / 1000;
  if (s < 45) return t("только что");
  if (s < 3600) {
    const m = Math.round(s / 60);
    return getLang() === 'en' ? `${m} ${plural(m, 'minute', 'minutes', 'minutes')} ago` : `${m} ${plural(m, t("минуту"), t("минуты"), t("минут"))} назад`;
  }
  if (s < 6 * 3600) {
    const h = Math.round(s / 3600);
    return getLang() === 'en' ? `${h} ${plural(h, 'hour', 'hours', 'hours')} ago` : `${h} ${plural(h, t("час"), t("часа"), t("часов"))} назад`;
  }
  return when(ts);
}

export function stamp(ts: number | string) {
  const d = new Date(ts);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${clock(d)}`;
}

const dayShort = () => [t("Вс"), t("Пн"), t("Вт"), t("Ср"), t("Чт"), t("Пт"), t("Сб")];

export function scheduleText(s: Schedule | undefined) {
  if (!s) return t("Вручную");
  const en = getLang() === 'en';
  switch (s.kind) {
    case 'interval': {
      const n = Number(s.every) || 60;
      if (n < 60) return en ? `Every ${n} ${plural(n, 'minute', 'minutes', 'minutes')}` : `Каждые ${n} ${plural(n, t("минуту"), t("минуты"), t("минут"))}`;
      const h = Math.round(n / 60);
      if (h === 1) return t("Каждый час");
      return en ? `Every ${h} ${plural(h, 'hour', 'hours', 'hours')}` : `Каждые ${h} ${plural(h, t("час"), t("часа"), t("часов"))}`;
    }
    case 'daily':
      return en ? `Every day at ${s.time}` : `Каждый день в ${s.time}`;
    case 'weekly': {
      const days = [...(s.days || [])].sort();
      const key = days.join(',');
      if (key === '1,2,3,4,5') return en ? `Weekdays at ${s.time}` : `По будням в ${s.time}`;
      if (key === '0,6') return en ? `Weekends at ${s.time}` : `По выходным в ${s.time}`;
      if (days.length === 7) return en ? `Every day at ${s.time}` : `Каждый день в ${s.time}`;
      const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
      return en ? `${order.map((d) => dayShort()[d]).join(', ')} at ${s.time}` : `${order.map((d) => dayShort()[d]).join(', ')} в ${s.time}`;
    }
    case 'cron':
      return en ? `Cron ${s.cron || '—'}` : `По правилу ${s.cron || '—'}`;
    case 'onchange':
      return t("Сразу после изменений");
    default:
      return t("Вручную");
  }
}

export function connLabel(c: Connection | undefined) {
  if (!c) return t("подключение удалено");
  if (c.type === 'webdav') return c.url || 'WebDAV';
  return `${c.user ? `${c.user}@` : ''}${c.host}${c.port && !['22', '21'].includes(String(c.port)) ? `:${c.port}` : ''}`;
}

export function protoLabel(c: Connection | undefined) {
  if (!c) return '';
  if (c.type === 'sftp') return 'SFTP';
  if (c.type === 'webdav') return 'WebDAV';
  if (c.tls === 'implicit') return 'FTPS';
  if (c.tls === 'explicit') return 'FTPES';
  return 'FTP';
}

export function remoteDisplay(job: Job) {
  const paths = jobSources(job);
  if (paths.length > 1) return paths.map((p) => p || '~').join(', ');
  return paths[0] ? paths[0] : t("~ (домашняя папка)");
}

/** Folders this job reads on the server. One entry when the job has a single path. */
export function jobSources(job: { remotePath: string; remotePaths?: string[] }) {
  const list = [...new Set((job.remotePaths || []).map((p) => String(p ?? '')))];
  return list.length > 1 ? list : [job.remotePath || ''];
}

/** Server path as the user should see it: absolute when the login folder is known. */
export function remoteAbs(conn: { homeDir?: string } | undefined, p: string) {
  if (p.startsWith('/')) return p;
  const home = conn?.homeDir;
  if (!home) return p ? `~/${p}` : '~';
  if (!p) return home;
  return home.endsWith('/') ? `${home}${p}` : `${home}/${p}`;
}

export function shortPath(p: string, max = 46) {
  if (!p || p.length <= max) return p;
  const sep = p.includes('\\') ? '\\' : '/';
  const parts = p.split(sep);
  if (parts.length <= 3) return `…${p.slice(-max + 1)}`;
  const head = parts.slice(0, 2).join(sep);
  let tail = parts[parts.length - 1];
  for (let i = parts.length - 2; i > 1; i--) {
    const next = `${parts[i]}${sep}${tail}`;
    if (head.length + next.length + 2 > max) break;
    tail = next;
  }
  return `${head}${sep}…${sep}${tail}`;
}

export const jobDirectionText = (job: Job) => {
  if (isDbJob(job)) return `${getLang() === 'en' ? 'Dump' : 'Дамп'} ${engineLabel[job.db.engine]}`;
  const local = isLocalJob(job);
  if (job.direction === 'bisync') return local ? t("Две папки в обе стороны") : t("В обе стороны");
  if (local) return t("Из папки в папку");
  return job.direction === 'upload' ? t("С компьютера на сервер") : t("С сервера на компьютер");
};

/** The non-copy side of a job as the user should see it. */
export const sourceText = (job: Job, conn: Connection | undefined) => {
  if (isLocalJob(job)) return job.remotePath;
  const paths = jobSources(job);
  if (paths.length <= 1) return remoteAbs(conn, paths[0] || '');
  return paths.map((p) => remoteAbs(conn, p)).join(' · ');
};
