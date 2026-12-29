import { contextBridge, ipcRenderer } from 'electron';

type Unsubscribe = () => void;

function on<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_e: unknown, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener as never);
  return () => ipcRenderer.removeListener(channel, listener as never);
}

const api = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    meta: () => ipcRenderer.invoke('app:meta'),
    openLogs: () => ipcRenderer.invoke('app:open-logs'),
    tailLog: (lines?: number) => ipcRenderer.invoke('app:tail-log', lines),
    openDataDir: () => ipcRenderer.invoke('app:open-data-dir'),
    openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
    restart: () => ipcRenderer.invoke('app:restart'),
    pickDirectory: () => ipcRenderer.invoke('app:pick-directory'),
    listExtensions: () => ipcRenderer.invoke('app:list-extensions'),
    addExtensionDir: (dir: string) => ipcRenderer.invoke('app:add-extension-dir', dir),
    removeExtensionDir: (dir: string) => ipcRenderer.invoke('app:remove-extension-dir', dir),
    onLauncher: (cb: (evt: unknown) => void) => on('event:launcher', cb),
    onKernelProgress: (cb: (p: unknown) => void) => on('kernel:progress', cb),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:save', patch),
    setDataDir: (dir: string) => ipcRenderer.invoke('settings:set-data-dir', dir),
    reset: () => ipcRenderer.invoke('settings:reset'),
  },
  profiles: {
    list: (keyword?: string) => ipcRenderer.invoke('profiles:list', keyword),
    get: (id: string) => ipcRenderer.invoke('profiles:get', id),
    create: (input: Record<string, unknown>) => ipcRenderer.invoke('profiles:create', input),
    update: (id: string, patch: Record<string, unknown>) => ipcRenderer.invoke('profiles:update', id, patch),
    setLock: (id: string, field: string, locked: boolean) =>
      ipcRenderer.invoke('profiles:set-lock', id, field, locked),
    randomize: (id: string, opts?: Record<string, unknown>) => ipcRenderer.invoke('profiles:randomize', id, opts ?? {}),
    preview: (id: string) => ipcRenderer.invoke('profiles:preview', id),
    delete: (id: string, opts?: { wipeData?: boolean }) => ipcRenderer.invoke('profiles:delete', id, opts ?? {}),
    duplicate: (id: string) => ipcRenderer.invoke('profiles:duplicate', id),
    batchCreate: (input: Record<string, unknown>) => ipcRenderer.invoke('profiles:batch-create', input),
    exportBundle: (ids?: string[]) => ipcRenderer.invoke('profiles:export', ids),
    importBundle: (strategy?: 'skip' | 'overwrite' | 'duplicate') => ipcRenderer.invoke('profiles:import', strategy),
    openDataDir: (id: string) => ipcRenderer.invoke('profiles:open-data-dir', id),
    start: (id: string) => ipcRenderer.invoke('profiles:start', id),
    stop: (id: string) => ipcRenderer.invoke('profiles:stop', id),
    restart: (id: string) => ipcRenderer.invoke('profiles:restart', id),
    stopAll: () => ipcRenderer.invoke('profiles:stop-all'),
  },
  proxies: {
    list: () => ipcRenderer.invoke('proxies:list'),
    upsert: (input: Record<string, unknown>) => ipcRenderer.invoke('proxies:upsert', input),
    remove: (id: string) => ipcRenderer.invoke('proxies:remove', id),
    test: (id: string) => ipcRenderer.invoke('proxies:test', id),
    probeExit: (id: string) => ipcRenderer.invoke('proxies:probe-exit', id),
  },
  kernel: {
    catalog: () => ipcRenderer.invoke('kernel:catalog'),
    install: (version: string) => ipcRenderer.invoke('kernel:install', version),
    remove: (version: string) => ipcRenderer.invoke('kernel:remove', version),
    applyVersion: (version: string) => ipcRenderer.invoke('kernel:apply-version', version),
    pickCustom: () => ipcRenderer.invoke('kernel:pick-custom'),
    clearCustom: () => ipcRenderer.invoke('kernel:clear-custom'),
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:maximize-toggle'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  },
};

contextBridge.exposeInMainWorld('fp', api);

export type FpApi = typeof api;
