export type ConnType = 'sftp' | 'ftp' | 'webdav';
export type FtpTls = 'none' | 'explicit' | 'implicit';
export type Direction = 'download' | 'upload' | 'bisync';
export type RunStatus = 'ok' | 'warn' | 'error' | 'stopped';
export type ScheduleKind = 'manual' | 'interval' | 'daily' | 'weekly' | 'cron' | 'onchange';

/** Job.connectionId when the other side is a folder on this computer (remotePath is absolute). */
export const LOCAL = 'local';

export interface Secret {
  pass?: string;
  keyPem?: string;
  keyPass?: string;
}

export interface Connection {
  id: string;
  name: string;
  type: ConnType;
  host: string;
  port?: string;
  user: string;
  auth?: 'password' | 'key' | 'agent';
  keyFile?: string;
  verifyHost?: boolean;
  hostKeys?: string;
  hostFingerprint?: string;
  homeDir?: string;
  insecureCipher?: boolean;
  disableHashcheck?: boolean;
  setModtime?: boolean;
  concurrency?: string;
  socksProxy?: string;
  tls?: FtpTls;
  skipCertCheck?: boolean;
  disableEpsv?: boolean;
  disableMlsd?: boolean;
  disableUtf8?: boolean;
  forceListHidden?: boolean;
  writingMdtm?: boolean;
  url?: string;
  vendor?: string;
  startPath?: string;
  hasPassword?: boolean;
  hasKey?: boolean;
  hasKeyPass?: boolean;
  createdAt?: number;
}

export type ConnDraft = Partial<Connection> & { secret?: Secret; repin?: boolean };

export interface Schedule {
  kind: ScheduleKind;
  time: string;
  days: number[];
  every: number;
  cron: string;
  debounce: number;
}

export type DbEngine = 'mysql' | 'postgres';

/** How to reach the database from the SSH session; empty host = local socket. */
export interface DbConfig {
  engine: DbEngine;
  host: string;
  port: string;
  user: string;
  osUser: string;
  maintDb: string;
  /** Empty = every database except `exclude`, including ones created later. */
  databases: string[];
  exclude: string[];
}

/** Grid retention: everything for `hours`, then one per day for `days`, then one per week for `weeks`. */
export interface Keep {
  hours: number;
  days: number;
  weeks: number;
}

export interface Job {
  id: string;
  kind: 'files' | 'db';
  db: DbConfig;
  keep: Keep;
  hasDbPassword?: boolean;
  name: string;
  group: string;
  connectionId: string;
  remotePath: string;
  /** Extra server folders copied into the same local folder. Empty means `remotePath` alone. */
  remotePaths?: string[];
  localPath: string;
  direction: Direction;
  mirror: boolean;
  schedule: Schedule;
  runOnStart: boolean;
  catchUp: boolean;
  filters: {
    exclude: string[];
    include: string[];
    minSize: string;
    maxSize: string;
    maxAge: string;
    minAge: string;
    excludeIfPresent: string;
    skipHidden: boolean;
  };
  versions: { enabled: boolean; keepDays: number };
  compare: 'modtime' | 'size' | 'checksum';
  skipNewerOnDest: boolean;
  ignoreExisting: boolean;
  perf: { transfers: number; checkers: number; multiThread: number; bwlimit: string; retries: number; lowLevelRetries: number; timeout: string };
  safety: { maxDelete: number; maxTransfer: string };
  bisync: { conflict: string; needsResync: boolean };
  lastRun?: { id: string; startedAt: number; endedAt: number; status: RunStatus; bytes: number; files: number; error: string };
  /** Set while the save disk or the server cannot be reached. Cleared after the next successful contact. */
  link?: { ok: boolean; at: number; side: 'disk' | 'server'; error: string };
  createdAt?: number;
}

export interface RunItem {
  name: string;
  size: number;
  what: string;
  error: string;
}

export interface Run {
  id: string;
  startedAt: number;
  endedAt: number;
  trigger: 'manual' | 'schedule' | 'startup' | 'catchup' | 'change';
  status: RunStatus;
  attempts: number;
  bytes: number;
  files: number;
  checks: number;
  deletes: number;
  moved: number;
  errors: number;
  speed: number;
  error: string;
  /** A reachability note, not a backup. Kept out of the launch totals. */
  kind?: 'link';
  rawError?: string;
  versionsDir?: string;
  items?: RunItem[];
  destBytes?: number;
  destFiles?: number;
  versionsBytes?: number;
}

export interface LedgerDay {
  bytes: number;
  files: number;
  runs: number;
  ok: number;
  warn: number;
  error: number;
  stopped: number;
  seconds: number;
  storage: Record<string, number>;
  versions: Record<string, number>;
  names: Record<string, string>;
}

export interface StatsJob {
  id: string;
  name: string;
  group: string;
  direction: Direction;
  connectionId: string;
  localPath: string;
  remotePath: string;
  paused: boolean;
  link: { ok: boolean; at: number; side: 'disk' | 'server'; error: string } | null;
  versionsEnabled: boolean;
  keepDays: number;
  local: { bytes: number; files: number; versionsBytes: number; dataBytes: number } | null;
  versions: { name: string; at: string; bytes: number | null; files: number | null }[];
  runs: Run[];
}

export interface StatsData {
  at: number;
  jobs: StatsJob[];
  ledger: Record<string, LedgerDay>;
}

export interface Transfer {
  name: string;
  size: number;
  bytes: number;
  percentage: number;
  speed: number;
  eta: number | null;
}

export interface Progress {
  kind: 'run' | 'check';
  bytes: number;
  totalBytes: number;
  speed: number;
  eta: number | null;
  transfers: number;
  totalTransfers: number;
  checks: number;
  totalChecks: number;
  listed: number;
  deletes: number;
  errors: number;
  elapsed: number;
  lastError: string;
  attempt: number;
  transferring: Transfer[];
}

export interface RunnerSnap {
  running: Record<string, { runId: string; kind: 'run' | 'check'; startedAt: number; attempt: number; retries?: number; trigger: string; stopping: boolean }>;
  queued: string[];
  nextRuns: Record<string, string>;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  closeToTray: boolean;
  openAtLogin: boolean;
  notify: 'errors' | 'all' | 'off';
  maxParallel: number;
  bwlimit: string;
  paused: boolean;
  /** Last folder picked as the local backup destination. */
  lastDir?: string;
  /** Empty follows the system language. */
  lang?: '' | 'ru' | 'en';
}

export interface AppState {
  platform: string;
  version: string;
  engine: { state: 'stopped' | 'starting' | 'ready' | 'error' | 'missing'; error: string; version: string };
  settings: Settings;
  connections: Connection[];
  jobs: Job[];
  tapes: Record<string, Run[]>;
  runner: RunnerSnap;
  license: LicenseState;
  locked: boolean;
  dataDir: string;
  defaultJob: Omit<Job, 'id'>;
}

export type LicenseStatus =
  | 'signed_out'
  | 'checking'
  | 'active'
  | 'error'
  | 'clock'
  | 'lease_expired'
  | 'expired'
  | 'unbound'
  | 'no_license'
  | 'no_seats'
  | 'over_limit'
  | 'account_blocked'
  | 'device_blocked';

export interface AccountDevice {
  id: string;
  name: string;
  os: string;
  arch: string;
  appVersion: string;
  activatedAt: number;
  lastSeenAt: number;
  current: boolean;
  overLimit: boolean;
  blocked: boolean;
}

export interface Account {
  user: { id: string; email: string; name: string; createdAt: number; trialUsed: boolean };
  license: { planId: string; planName: string; seats: number; trial: boolean; startsAt: number; expiresAt: number; active: boolean; daysLeft: number } | null;
  devices: AccountDevice[];
  unbinds: { used: number; limit: number; left: number; resetsAt: number | null };
}

export interface LicenseState {
  status: LicenseStatus;
  email: string;
  message: string;
  offline: boolean;
  busy: boolean;
  planId: string;
  planName: string;
  seats: number;
  trial: boolean;
  until: number;
  offlineUntil: number;
  daysLeft: number;
  lastSync: number;
  deviceName: string;
  account: Account | null;
  site: string;
}

export interface Plan {
  id: string;
  name: string;
  seats: number;
  prices: Record<string, number>;
  popular: boolean;
}

export type LicenseResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; code: string; offline: boolean; license: LicenseState };

export interface TestResult {
  ok: boolean;
  ms: number;
  error?: string;
  raw?: string;
  dirs?: string[];
  about?: { free?: number; total?: number; used?: number } | null;
  hostKeys?: string;
  fingerprint?: string;
  detected?: { shellType: string; md5sumCommand: string; sha1sumCommand: string };
}

export interface DbProbe {
  ok: boolean;
  ms: number;
  version?: string;
  databases?: { name: string; size: number | null }[];
  error?: string;
  raw?: string;
}

export interface DumpGroup {
  db: string;
  files: { name: string; path: string; at: string; size: number }[];
}

export interface BrowseEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: string;
}

export interface CheckList {
  count: number;
  items: string[];
}

export interface CheckResult {
  ok: boolean;
  stopped?: boolean;
  error?: string;
  raw?: string;
  at?: number;
  hashType?: string;
  checked?: number;
  direction?: Direction;
  mirror?: boolean;
  newFiles?: CheckList;
  changed?: CheckList;
  extra?: CheckList;
  errors?: CheckList;
}

export interface LogEntry {
  t: string;
  level: string;
  msg: string;
  object: string;
}

type Res<T = object> = Promise<({ ok: true } & T) | { ok: false; error: string }>;

export interface BridgeApi {
  platform: string;
  getState(): Promise<AppState>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  testConnection(draft: ConnDraft & { startPath?: string }): Promise<TestResult>;
  browse(args: { connectionId?: string; draft?: ConnDraft; path: string }): Promise<{ ok: boolean; entries?: BrowseEntry[]; home?: string; error?: string; raw?: string }>;
  saveConnection(draft: ConnDraft): Res<{ connection: Connection }>;
  deleteConnection(id: string): Res;
  /** `dbPass` undefined keeps the stored database password. */
  saveJob(job: Partial<Job> & { dbPass?: string }): Res<{ job: Job }>;
  testDb(args: { connectionId: string; jobId?: string; db: DbConfig; pass?: string }): Promise<DbProbe>;
  dumps(id: string): Promise<DumpGroup[]>;
  deleteJob(id: string, opts?: { local?: boolean; remote?: boolean }): Res;
  reorderJobs(ids: string[]): Res;
  runJob(id: string): Promise<{ ok: boolean; error?: string }>;
  stopJob(id: string): Res;
  checkJob(id: string): Promise<CheckResult>;
  history(id: string): Promise<Run[]>;
  versions(id: string): Promise<{ name: string; at: string; path: string }[]>;
  schedulePreview(s: Schedule): Promise<{ expr: string; runs?: string[]; error?: string }>;
  engineLogs(): Promise<LogEntry[]>;
  pickFolder(opts?: { title?: string; defaultPath?: string }): Promise<string | null>;
  pickFile(opts?: { title?: string; defaultPath?: string }): Promise<string | null>;
  readKey(file: string): Promise<string>;
  diskSpace(path: string): Promise<{ free: number; total: number } | null>;
  stats(opts?: { force?: boolean }): Promise<StatsData>;
  license: {
    requestCode(email: string): Promise<LicenseResult<{ ttl: number }>>;
    verify(email: string, code: string, consent?: boolean): Promise<LicenseResult<LicenseState>>;
    activate(): Promise<LicenseResult>;
    sync(): Promise<LicenseResult>;
    unbind(id: string): Promise<LicenseResult<LicenseState>>;
    release(): Promise<LicenseResult<LicenseState>>;
    logout(): Promise<LicenseResult<LicenseState>>;
    plans(): Promise<LicenseResult<{ plans: Plan[]; terms: number[]; defaultTerm: number }>>;
    pay(planId: string, months: number): Promise<LicenseResult<{ url: string; number: string | number }>>;
    payStatus(number: string | number): Promise<LicenseResult<{ status: string }>>;
    openSite(path?: string): Promise<boolean>;
  };
  openPath(p: string): Promise<boolean>;
  reveal(p: string): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  quit(): void;
  onState(cb: (s: AppState) => void): () => void;
  onProgress(cb: (p: Record<string, Progress>) => void): () => void;
  onWindow(cb: (w: { maximized: boolean }) => void): () => void;
  onFocusJob(cb: (id: string) => void): () => void;
  updateGet(): Promise<{ version: string; notes: string; url: string; size: number } | null>;
  updateCheck(): Promise<{ version: string; notes: string; url: string; size: number } | null>;
  updateInstall(): Promise<{ ok: boolean; error?: string }>;
  onUpdate(cb: (u: { version: string; notes: string; size: number }) => void): () => void;
  onUpdateOpen(cb: (u: { version: string; notes: string; size: number }) => void): () => void;
  onUpdateProgress(cb: (p: { phase: 'downloading' | 'launching'; percent: number; received: number; total: number }) => void): () => void;
}

declare global {
  interface Window {
    bm: BridgeApi;
  }
}
