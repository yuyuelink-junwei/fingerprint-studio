import type { AppSettings } from './types';
import type { DocStore } from './db';

export function defaultSettings(dataDir: string): AppSettings {
  return {
    id: 'app',
    kernelVersion: '150.0.7871.186',
    customKernelPath: '',
    dataDir,
    maxRunning: 0,
    logLevel: 'info',
    defaultStartUrl: 'about:blank',
    autoRandomOnCreate: true,
    autoGeoMatch: false,
    minimizeToTray: false,
    updatedAt: Date.now(),
  };
}

export function loadSettings(store: DocStore, dataDir: string): AppSettings {
  const stored = store.get<AppSettings>('settings', 'app');
  const base = defaultSettings(dataDir);
  if (!stored) {
    store.put('settings', base);
    return base;
  }
  // 兼容老版本字段：缺失项用默认值补齐
  const merged: AppSettings = { ...base, ...stored, id: 'app', dataDir: stored.dataDir || dataDir };
  return merged;
}

export function saveSettings(store: DocStore, next: AppSettings): AppSettings {
  const value: AppSettings = { ...next, id: 'app', updatedAt: Date.now() };
  store.put('settings', value);
  return value;
}
