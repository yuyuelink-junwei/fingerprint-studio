import type { DocStore } from './core/db';
import type { Logger } from './core/logger';
import type { AppPaths } from './core/paths';
import type { ProfileRepo } from './core/profiles';
import type { ProxyRepo } from './core/proxies';
import type { Launcher } from './core/launch';
import type { AppSettings } from './core/types';

export interface AppContext {
  store: DocStore;
  paths: AppPaths;
  settings: AppSettings;
  backend: 'sqlite' | 'json';
  backendWarning?: string;
  bootFile: string;
  profiles: ProfileRepo;
  proxies: ProxyRepo;
  launcher: Launcher;
  log: Logger;
  saveSettings(next: AppSettings): AppSettings;
  broadcast(channel: string, payload: unknown): void;
  setDataDir(dir: string): { ok: boolean; error?: string; restartRequired: boolean };
}
