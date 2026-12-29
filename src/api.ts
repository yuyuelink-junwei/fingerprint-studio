import type {
  AppInfo,
  AppSettings,
  ExitInfo,
  KernelCatalogResult,
  MetaResult,
  KernelProgress,
  LauncherEvent,
  PreviewResult,
  Profile,
  ProfileField,
  ProfileListResult,
  ProxyTestResult,
  SafeProxy,
} from './types';
import type { Issue } from '../electron/core/fingerprint';

export interface ExtensionInfo {
  dir: string;
  name: string;
  version: string;
  valid: boolean;
}

interface FpBridge {
  app: {
    info(): Promise<AppInfo>;
    meta(): Promise<import('./types').MetaResult>;
    openLogs(): Promise<string>;
    tailLog(lines?: number): Promise<{ file: string; text: string; size: number }>;
    openDataDir(): Promise<string>;
    openExternal(url: string): Promise<boolean>;
    restart(): Promise<void>;
    pickDirectory(): Promise<string | null>;
    listExtensions(): Promise<ExtensionInfo[]>;
    addExtensionDir(dir: string): Promise<{ ok: boolean; error?: string; settings?: AppSettings }>;
    removeExtensionDir(dir: string): Promise<AppSettings>;
    onLauncher(cb: (evt: LauncherEvent) => void): () => void;
    onKernelProgress(cb: (p: KernelProgress) => void): () => void;
  };
  settings: {
    get(): Promise<AppSettings>;
    save(patch: Partial<AppSettings>): Promise<AppSettings>;
    setDataDir(dir: string): Promise<{ ok: boolean; error?: string; restartRequired: boolean }>;
    reset(): Promise<AppSettings>;
  };
  profiles: {
    list(keyword?: string): Promise<ProfileListResult>;
    get(id: string): Promise<Profile>;
    create(input: { name?: string; group?: string; proxyId?: string | null; startUrls?: string[] }): Promise<Profile>;
    update(id: string, patch: Partial<Profile>): Promise<{ profile: Profile; issues: Issue[] }>;
    setLock(id: string, field: string, locked: boolean): Promise<Profile>;
    randomize(id: string, opts?: { fields?: ProfileField[]; seed?: number }): Promise<{ profile: Profile; issues: Issue[] }>;
    preview(id: string): Promise<PreviewResult>;
    delete(id: string, opts?: { wipeData?: boolean }): Promise<boolean>;
    duplicate(id: string): Promise<Profile>;
    batchCreate(input: {
      count: number;
      prefix?: string;
      group?: string;
      proxyIds?: string[];
      startIndex?: number;
      startUrls?: string[];
    }): Promise<Profile[]>;
    exportBundle(ids?: string[]): Promise<{ path: string; count: number } | null>;
    importBundle(strategy?: 'skip' | 'overwrite' | 'duplicate'): Promise<{ imported: number; skipped: number; renamed: number } | null>;
    openDataDir(id: string): Promise<string>;
    start(id: string): Promise<{ ok: boolean; error?: string; warnings?: string[] }>;
    stop(id: string): Promise<{ ok: boolean; error?: string }>;
    restart(id: string): Promise<{ ok: boolean; error?: string; warnings?: string[] }>;
    stopAll(): Promise<boolean>;
  };
  proxies: {
    list(): Promise<SafeProxy[]>;
    upsert(input: {
      id?: string;
      name: string;
      protocol: 'http' | 'https' | 'socks5';
      host: string;
      port: number;
      username?: string;
      password?: string;
      note?: string;
    }): Promise<SafeProxy>;
    remove(id: string): Promise<boolean>;
    test(id: string): Promise<ProxyTestResult>;
    probeExit(id: string): Promise<ExitInfo>;
  };
  kernel: {
    catalog(): Promise<KernelCatalogResult>;
    install(version: string): Promise<unknown>;
    remove(version: string): Promise<unknown>;
    applyVersion(version: string): Promise<AppSettings>;
    pickCustom(): Promise<string | null>;
    clearCustom(): Promise<boolean>;
  };
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
  };
}

declare global {
  interface Window {
    fp: FpBridge;
  }
}

function bridge(): FpBridge {
  if (!window.fp) throw new Error('主进程桥接未就绪（preload 未加载）');
  return window.fp;
}

/** 把 IPC 抛出的错误统一成可展示的中文消息 */
export function errorText(err: unknown): string {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  const msg = (err as Error).message ?? String(err);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^Error: /, '');
}

export const api = {
  app: {
    info: () => bridge().app.info(),
    meta: () => bridge().app.meta(),
    openLogs: () => bridge().app.openLogs(),
    tailLog: (lines?: number) => bridge().app.tailLog(lines),
    openDataDir: () => bridge().app.openDataDir(),
    openExternal: (url: string) => bridge().app.openExternal(url),
    restart: () => bridge().app.restart(),
    pickDirectory: () => bridge().app.pickDirectory(),
    listExtensions: () => bridge().app.listExtensions(),
    addExtensionDir: (dir: string) => bridge().app.addExtensionDir(dir),
    removeExtensionDir: (dir: string) => bridge().app.removeExtensionDir(dir),
    onLauncher: (cb: (e: LauncherEvent) => void) => bridge().app.onLauncher(cb),
    onKernelProgress: (cb: (p: KernelProgress) => void) => bridge().app.onKernelProgress(cb),
  },
  settings: {
    get: () => bridge().settings.get(),
    save: (patch: Partial<AppSettings>) => bridge().settings.save(patch),
    setDataDir: (dir: string) => bridge().settings.setDataDir(dir),
    reset: () => bridge().settings.reset(),
  },
  profiles: {
    list: (keyword?: string) => bridge().profiles.list(keyword),
    get: (id: string) => bridge().profiles.get(id),
    create: (input: { name?: string; group?: string; proxyId?: string | null; startUrls?: string[] }) =>
      bridge().profiles.create(input),
    update: (id: string, patch: Partial<Profile>) => bridge().profiles.update(id, patch),
    setLock: (id: string, field: string, locked: boolean) => bridge().profiles.setLock(id, field, locked),
    randomize: (id: string, opts?: { fields?: ProfileField[]; seed?: number }) => bridge().profiles.randomize(id, opts),
    preview: (id: string) => bridge().profiles.preview(id),
    delete: (id: string, opts?: { wipeData?: boolean }) => bridge().profiles.delete(id, opts),
    duplicate: (id: string) => bridge().profiles.duplicate(id),
    batchCreate: (input: {
      count: number;
      prefix?: string;
      group?: string;
      proxyIds?: string[];
      startIndex?: number;
      startUrls?: string[];
    }) => bridge().profiles.batchCreate(input),
    exportBundle: (ids?: string[]) => bridge().profiles.exportBundle(ids),
    importBundle: (strategy?: 'skip' | 'overwrite' | 'duplicate') => bridge().profiles.importBundle(strategy),
    openDataDir: (id: string) => bridge().profiles.openDataDir(id),
    start: (id: string) => bridge().profiles.start(id),
    stop: (id: string) => bridge().profiles.stop(id),
    restart: (id: string) => bridge().profiles.restart(id),
    stopAll: () => bridge().profiles.stopAll(),
  },
  proxies: {
    list: () => bridge().proxies.list(),
    upsert: (input: Parameters<FpBridge['proxies']['upsert']>[0]) => bridge().proxies.upsert(input),
    remove: (id: string) => bridge().proxies.remove(id),
    test: (id: string) => bridge().proxies.test(id),
    probeExit: (id: string) => bridge().proxies.probeExit(id),
  },
  kernel: {
    catalog: () => bridge().kernel.catalog(),
    install: (version: string) => bridge().kernel.install(version),
    remove: (version: string) => bridge().kernel.remove(version),
    applyVersion: (version: string) => bridge().kernel.applyVersion(version),
    pickCustom: () => bridge().kernel.pickCustom(),
    clearCustom: () => bridge().kernel.clearCustom(),
  },
  window: {
    minimize: () => bridge().window.minimize(),
    toggleMaximize: () => bridge().window.toggleMaximize(),
    close: () => bridge().window.close(),
    isMaximized: () => bridge().window.isMaximized(),
  },
};
