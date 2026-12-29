import type { AppSettings } from './types';
import type { DocStore } from './db';
import { defaultRelease } from './kernel';

export function defaultSettings(dataDir: string): AppSettings {
  return {
    id: 'app',
    kernelVersion: defaultRelease().version,
    customKernelPath: '',
    dataDir,
    maxRunning: 0,
    logLevel: 'info',
    defaultStartUrl: 'https://ippure.com',
    autoRandomOnCreate: true,
    autoGeoMatch: false,
    minimizeToTray: false,
    extensionDirs: [],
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
  // 迁移：150.0.7871.186 存在 Canvas 回读崩溃（Crashpad_NotConnectedToHandler），自动切到当前默认内核
  if (merged.kernelVersion === '150.0.7871.186' && !merged.customKernelPath) {
    merged.kernelVersion = base.kernelVersion;
    store.put('settings', merged);
  }
  return merged;
}

export function saveSettings(store: DocStore, next: AppSettings): AppSettings {
  const value: AppSettings = { ...next, id: 'app', updatedAt: Date.now() };
  store.put('settings', value);
  return value;
}
