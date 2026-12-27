export type {
  AppSettings,
  Brand,
  KernelInstall,
  KernelRelease,
  OsPlatform,
  Profile,
  ProfileField,
  ProxyProtocol,
  RunningState,
  SpoofingSwitches,
  ProxyTestResult,
  ImportBundle,
} from '../electron/core/types';

export type { SafeProxy, ProxyInput } from '../electron/core/proxies';
export type { Issue, ArgPreview } from '../electron/core/fingerprint';
export type { RuntimeEntry, LaunchOutcome, LauncherEvent } from '../electron/core/launch';
export type { KernelProgress } from '../electron/core/kernel';
export type { ExitInfo } from '../electron/core/geo';
export type { OsTemplate, OsVersionTemplate, LocaleTemplate } from '../electron/core/templates';

import type {
  AppSettings,
  KernelInstall,
  KernelRelease,
  Profile,
  RunningState,
} from '../electron/core/types';
import type { LocaleTemplate, OsTemplate } from '../electron/core/templates';
import type { ArgPreview, Issue } from '../electron/core/fingerprint';
import type { RuntimeEntry } from '../electron/core/launch';

export interface MetaResult {
  osTemplates: OsTemplate[];
  locales: LocaleTemplate[];
  timezones: string[];
  langs: string[];
  brands: string[];
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  dataDir: string;
  dbFile: string;
  dbBackend: 'sqlite' | 'json';
  backendWarning: string | null;
  logFile: string;
  packaged: boolean;
  kernel: {
    version: string;
    resolved: { exePath: string; version: string; source: string } | null;
    installed: KernelInstall[];
  };
}

export interface ProfileListResult {
  profiles: Profile[];
  groups: string[];
  running: RuntimeEntry[];
  kernel: { version: string; ready: boolean; source: string | null; missing: boolean };
  backend: 'sqlite' | 'json';
}

export interface KernelCatalogResult {
  releases: KernelRelease[];
  installed: KernelInstall[];
  current: string;
  customPath: string;
  resolved: { exePath: string; version: string; source: string } | null;
  kernelsDir: string;
  bundledDir: string;
}

export interface PreviewResult {
  exePath: string | null;
  args: string[];
  preview: ArgPreview[];
  issues: Issue[];
}

export interface Toast {
  id: number;
  kind: 'ok' | 'err' | 'info';
  text: string;
}

export type { AppSettings as Settings, RunningState as RuntimeState };
