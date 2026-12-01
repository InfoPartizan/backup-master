const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('bm', {
  platform: process.platform,
  getState: () => ipcRenderer.invoke('state:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),

  testConnection: (draft) => ipcRenderer.invoke('conn:test', draft),
  browse: (args) => ipcRenderer.invoke('conn:browse', args),
  saveConnection: (draft) => ipcRenderer.invoke('conn:save', draft),
  deleteConnection: (id) => ipcRenderer.invoke('conn:delete', id),

  saveJob: (job) => ipcRenderer.invoke('job:save', job),
  deleteJob: (id, opts) => ipcRenderer.invoke('job:delete', { id, ...opts }),
  reorderJobs: (ids) => ipcRenderer.invoke('job:reorder', ids),
  runJob: (id) => ipcRenderer.invoke('job:run', id),
  stopJob: (id) => ipcRenderer.invoke('job:stop', id),
  checkJob: (id) => ipcRenderer.invoke('job:check', id),
  history: (id) => ipcRenderer.invoke('job:history', id),
  versions: (id) => ipcRenderer.invoke('job:versions', id),
  dumps: (id) => ipcRenderer.invoke('job:dumps', id),
  testDb: (args) => ipcRenderer.invoke('db:test', args),
  stats: (opts) => ipcRenderer.invoke('stats:get', opts),
  schedulePreview: (schedule) => ipcRenderer.invoke('schedule:preview', schedule),
  engineLogs: () => ipcRenderer.invoke('engine:logs'),

  license: {
    requestCode: (email) => ipcRenderer.invoke('license:code', email),
    verify: (email, code, consent) => ipcRenderer.invoke('license:verify', { email, code, consent }),
    activate: () => ipcRenderer.invoke('license:activate'),
    sync: () => ipcRenderer.invoke('license:sync'),
    unbind: (id) => ipcRenderer.invoke('license:unbind', id),
    release: () => ipcRenderer.invoke('license:release'),
    logout: () => ipcRenderer.invoke('license:logout'),
    plans: () => ipcRenderer.invoke('license:plans'),
    pay: (planId, months) => ipcRenderer.invoke('license:pay', { planId, months }),
    payStatus: (number) => ipcRenderer.invoke('license:payStatus', number),
    openSite: (p) => ipcRenderer.invoke('license:site', p),
  },

  pickFolder: (opts) => ipcRenderer.invoke('dialog:folder', opts),
  pickFile: (opts) => ipcRenderer.invoke('dialog:file', opts),
  readKey: (file) => ipcRenderer.invoke('fs:readKey', file),
  diskSpace: (p) => ipcRenderer.invoke('fs:space', p),
  openPath: (p) => ipcRenderer.invoke('shell:open', p),
  reveal: (p) => ipcRenderer.invoke('shell:reveal', p),
  openExternal: (url) => ipcRenderer.invoke('shell:external', url),

  minimize: () => ipcRenderer.send('win:min'),
  toggleMaximize: () => ipcRenderer.send('win:max'),
  close: () => ipcRenderer.send('win:close'),
  quit: () => ipcRenderer.send('app:quit'),

  onState: on('state'),
  onProgress: on('progress'),
  onWindow: on('window'),
  onFocusJob: on('focus-job'),
  updateGet: () => ipcRenderer.invoke('update:get'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdate: on('update'),
  onUpdateOpen: on('update-open'),
  onUpdateProgress: on('update-progress'),
});
