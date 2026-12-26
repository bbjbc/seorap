import {
  contextBridge,
  type IpcRendererEvent,
  ipcRenderer,
  webUtils,
} from 'electron';

function invoke<C extends Seorap.IpcChannel>(
  channel: C,
  ...args: Seorap.Ipc[C]['args']
): Promise<Seorap.Ipc[C]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<
    Seorap.Ipc[C]['result']
  >;
}

function on<E extends keyof Seorap.Events>(
  channel: E,
  cb: (payload: Seorap.Events[E]) => void,
): Seorap.Unsubscribe {
  const handler = (_e: IpcRendererEvent, payload: unknown): void =>
    cb(payload as Seorap.Events[E]);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: Seorap.Api = {
  listItems: () => invoke('items:list'),
  fullText: (id) => invoke('items:fullText', id),
  addNote: () => invoke('items:addNote'),
  addText: (text, opts) => invoke('items:addText', text, opts),
  addFiles: (paths) => invoke('items:addFiles', paths),
  addBuffers: (blobs) => invoke('items:addBuffers', blobs),
  addUrl: (url) => invoke('items:addUrl', url),
  captureClipboard: () => invoke('items:captureClipboard'),
  updateItem: (id, patch) => invoke('items:update', id, patch),
  deleteItems: (ids) => invoke('items:delete', ids),
  reorderItems: (ids) => invoke('items:reorder', ids),
  copyItem: (id) => invoke('items:copy', id),
  openItem: (id) => invoke('items:open', id),
  viewItem: (id) => invoke('items:view', id),
  showInFolder: (id) => invoke('items:showInFolder', id),
  contextMenu: (ids, inNote) => invoke('items:contextMenu', ids, inNote),
  startDrag: (ids) => ipcRenderer.send('items:startDrag', ids),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  vault: {
    status: () => invoke('vault:status'),
    setup: (pw) => invoke('vault:setup', pw),
    unlock: (pw) => invoke('vault:unlock', pw),
    lock: () => invoke('vault:lock'),
    touch: () => invoke('vault:touch'),
    list: () => invoke('vault:list'),
    secret: (id) => invoke('vault:secret', id),
    add: (fields) => invoke('vault:add', fields),
    update: (id, patch) => invoke('vault:update', id, patch),
    remove: (id) => invoke('vault:remove', id),
    copy: (id, field) => invoke('vault:copy', id, field),
    changePassword: (oldPw, newPw) =>
      invoke('vault:changePassword', oldPw, newPw),
    generate: (len, symbols) => invoke('vault:generate', len, symbols),
    strength: (pw) => invoke('vault:strength', pw),
    export: (pw) => invoke('vault:export', pw),
    onLocked: (cb) => on('vault:locked', cb),
  },

  planner: {
    get: () => invoke('planner:get'),
    saveEvent: (input) => invoke('planner:saveEvent', input),
    saveTask: (input) => invoke('planner:saveTask', input),
    remove: (kind, id) => invoke('planner:remove', kind, id),
    onChanged: (cb) => on('planner:changed', cb),
    onOpen: (cb) => on('planner:open', cb),
  },

  docs: {
    get: () => invoke('docs:get'),
    refresh: () => invoke('docs:refresh'),
    open: (file) => invoke('docs:open', file),
    add: (paths) => invoke('docs:add', paths),
    remove: (target) => invoke('docs:remove', target),
    toggle: (dir) => invoke('docs:toggle', dir),
    pickFile: () => invoke('docs:pickFile'),
    pickFolder: () => invoke('docs:pickFolder'),
    edit: () => invoke('docs:edit'),
    pickEditor: () => invoke('docs:pickEditor'),
    keep: () => invoke('docs:keep'),
    allowRemote: () => invoke('docs:allowRemote'),
    link: (href) => invoke('docs:link', href),
    onChanged: (cb) => on('docs:changed', cb),
    onShow: (cb) => on('docs:show', () => cb()),
  },

  getSettings: () => invoke('settings:get'),
  setSettings: (patch) => invoke('settings:set', patch),
  getStats: () => invoke('settings:stats'),
  openDataDir: () => invoke('settings:openDataDir'),
  pickDataDir: () => invoke('settings:pickDataDir'),
  runCleanup: (days) => invoke('settings:runCleanup', days),

  hideWindow: () => invoke('window:hide'),
  openExternal: (url) => invoke('shell:openExternal', url),

  checkUpdate: () => invoke('update:check'),
  updateStatus: () => invoke('update:status'),
  advanceUpdate: () => invoke('update:advance'),
  onUpdateChanged: (cb) => on('update:changed', cb),

  onItemsChanged: (cb) => on('items:changed', cb),
  onUiAction: (cb) => on('ui:action', cb),
  onFlash: (cb) => on('ui:flash', cb),
  onWindowShown: (cb) => on('window:shown', () => cb()),
  onFlush: (cb) => on('app:flush', () => cb()),
  onSettingsChanged: (cb) => on('settings:changed', cb),
};

contextBridge.exposeInMainWorld('scrap', api);
