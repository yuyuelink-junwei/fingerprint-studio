import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppContext } from './context';
import { defaultRelease, findRelease, installKernel, KERNEL_CATALOG, listInstalled, removeKernel, resolveKernel } from './core/kernel';
import { buildArgPreview, buildChromiumArgs, createProfile, patchField, randomizeProfile, validateProfile } from './core/fingerprint';
import { localeFromExit } from './core/geo';
import { probeExitViaProxy } from './core/geo';
import { LocalProxyForwarder } from './core/proxy';
import { testProxyConfig } from './core/proxies';
import { defaultSettings, saveSettings } from './core/settings';
import { ALL_LANGS, ALL_TIMEZONES, LOCALES, OS_TEMPLATES } from './core/templates';
import { LOCKABLE_FIELDS, SPOOFING_KEYS, type AppSettings, type Profile, type ProfileField } from './core/types';
import { profileDataDir } from './core/paths';
import { dedupeUrls } from './core/url-presets';
import { readExtensionInfo, validExtensionDirs } from './core/launch';

const FP_FIELDS: ProfileField[] = [
  'seed',
  'os',
  'osVersion',
  'brand',
  'brandVersion',
  'hardwareConcurrency',
  'lang',
  'acceptLang',
  'timezone',
  'windowSize',
];

function currentRelease(ctx: AppContext) {
  return findRelease(ctx.settings.kernelVersion) ?? defaultRelease();
}

export function registerIpc(ctx: AppContext): void {
  /* ------------------------------------------------------------------ app */

  ipcMain.handle('app:info', () => {
    const resolved = resolveKernel(ctx.paths, ctx.store, ctx.settings);
    return {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      dataDir: ctx.paths.dataDir,
      dbFile: ctx.store.file,
      dbBackend: ctx.backend,
      backendWarning: ctx.backendWarning ?? null,
      logFile: join(ctx.paths.logsDir, 'app.log'),
      packaged: app.isPackaged,
      kernel: {
        version: ctx.settings.kernelVersion,
        resolved,
        installed: listInstalled(ctx.paths, ctx.store),
      },
    };
  });

  /** 渲染层需要的静态元数据（系统版本模板、区域、时区、语言） */
  ipcMain.handle('app:meta', () => ({
    osTemplates: OS_TEMPLATES,
    locales: LOCALES,
    timezones: ALL_TIMEZONES,
    langs: ALL_LANGS,
    brands: ['Chrome', 'Edge', 'Opera', 'Vivaldi', 'Chromium'],
  }));

  ipcMain.handle('app:open-logs', async () => {
    const file = join(ctx.paths.logsDir, 'app.log');
    if (existsSync(file)) shell.showItemInFolder(file);
    return file;
  });

  ipcMain.handle('app:tail-log', (_e, lines = 300) => {
    const file = join(ctx.paths.logsDir, 'app.log');
    if (!existsSync(file)) return { file, text: '（日志文件还未生成）', size: 0 };
    const raw = readFileSync(file, 'utf8');
    const all = raw.split(/\r?\n/);
    const n = Math.max(50, Math.min(2000, Number(lines) || 300));
    return { file, text: all.slice(-n).join('\n'), size: raw.length };
  });

  ipcMain.handle('app:open-data-dir', async () => {
    await shell.openPath(ctx.paths.dataDir);
    return ctx.paths.dataDir;
  });

  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('只允许打开 http/https 链接');
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('app:restart', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('app:pick-directory', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'], title: '选择目录' });
    if (res.canceled || !res.filePaths.length) return null;
    return res.filePaths[0];
  });

  /* ------------------------------------------------------- extensions */

  ipcMain.handle('app:list-extensions', () => {
    return (ctx.settings.extensionDirs ?? []).map((dir) => {
      const info = readExtensionInfo(dir);
      return info
        ? { dir, name: info.name, version: info.version, valid: true }
        : { dir, name: '(无效或已删除)', version: '', valid: false };
    });
  });

  ipcMain.handle('app:add-extension-dir', async (_e, dirRaw: string) => {
    const dir = String(dirRaw ?? '').trim();
    if (!dir) return { ok: false, error: '目录为空' };
    if (!existsSync(dir)) return { ok: false, error: '目录不存在' };
    const info = readExtensionInfo(dir);
    if (!info) {
      return {
        ok: false,
        error: '该目录不是解压后的扩展程序：根目录需要 manifest.json（可从 Chrome 应用商店下载 CRX 后解压，或获取扩展源码）',
      };
    }
    const current = ctx.settings.extensionDirs ?? [];
    if (!current.includes(dir)) {
      ctx.settings = ctx.saveSettings({ ...ctx.settings, extensionDirs: [...current, dir] });
      ctx.log.info('已添加扩展目录', { dir, name: info.name, version: info.version });
    }
    return { ok: true, settings: ctx.settings };
  });

  ipcMain.handle('app:remove-extension-dir', (_e, dirRaw: string) => {
    const dir = String(dirRaw ?? '').trim();
    const next = (ctx.settings.extensionDirs ?? []).filter((d) => d !== dir);
    ctx.settings = ctx.saveSettings({ ...ctx.settings, extensionDirs: next });
    ctx.log.info('已移除扩展目录', { dir });
    return ctx.settings;
  });

  /* ------------------------------------------------------------- settings */

  ipcMain.handle('settings:get', () => ctx.settings);

  ipcMain.handle('settings:save', (_e, patch: Partial<AppSettings>) => {
    const next: AppSettings = { ...ctx.settings, ...patch, id: 'app' };
    if (next.maxRunning < 0) next.maxRunning = 0;
    const saved = ctx.saveSettings(next);
    ctx.settings = saved;
    ctx.log.info('设置已保存', { kernelVersion: saved.kernelVersion, maxRunning: saved.maxRunning });
    return saved;
  });

  ipcMain.handle('settings:set-data-dir', (_e, dir: string) => {
    if (typeof dir !== 'string' || !dir.trim()) throw new Error('目录不能为空');
    if (dir.includes('"')) throw new Error('目录名不能包含引号');
    return ctx.setDataDir(dir.trim());
  });

  ipcMain.handle('settings:reset', () => {
    const base = defaultSettings(ctx.paths.dataDir);
    const saved = saveSettings(ctx.store, base);
    ctx.settings = saved;
    return saved;
  });

  /* ------------------------------------------------------------- profiles */

  ipcMain.handle('profiles:list', (_e, keyword?: string) => {
    const repo = ctx.profiles;
    const profiles = keyword ? repo.search(keyword) : repo.list();
    const running = ctx.launcher.list();
    const resolved = resolveKernel(ctx.paths, ctx.store, ctx.settings);
    return {
      profiles,
      groups: repo.groups(),
      running,
      kernel: {
        version: ctx.settings.kernelVersion,
        ready: Boolean(resolved) && !ctx.settings.customKernelPath,
        source: resolved?.source ?? null,
        missing: !resolved,
      },
      backend: ctx.backend,
    };
  });

  ipcMain.handle('profiles:get', (_e, id: string) => {
    const p = ctx.profiles.get(id);
    if (!p) throw new Error('环境不存在');
    return p;
  });

  ipcMain.handle(
    'profiles:create',
    (_e, input: { name?: string; group?: string; proxyId?: string | null; startUrls?: string[] }) => {
    const release = currentRelease(ctx);
    let localeHint;
    let geoMatch = ctx.settings.autoGeoMatch;
    if (input.proxyId) {
      const cfg = ctx.proxies.get(input.proxyId);
      if (cfg?.lastTest?.ok && cfg.lastTest.countryCode) {
        localeHint = localeFromExit({ countryCode: cfg.lastTest.countryCode, timezone: cfg.lastTest.timezone });
      }
    }
    const { profile } = createProfile({
      name: (input.name ?? '').trim() || `环境 ${ctx.profiles.list().length + 1}`,
      kernel: release,
      localeHint,
      geoMatch,
    });
    const saved = ctx.profiles.save({
      ...profile,
      group: input.group ?? '',
      proxyId: input.proxyId ?? null,
      startUrls: dedupeUrls(input.startUrls ?? []),
      // 与全局默认保持一致，否则“按出口匹配时区语言”在启动时不会生效
      geoMatch: ctx.settings.autoGeoMatch,
    });
    ctx.log.info('新建环境', { id: saved.id, name: saved.name, seed: saved.seed });
    return saved;
    },
  );

  ipcMain.handle('profiles:update', (_e, id: string, patch: Partial<Profile>) => {
    const existing = ctx.profiles.get(id);
    if (!existing) throw new Error('环境不存在');
    const release = currentRelease(ctx);
    let working: Profile = { ...existing };
    for (const key of Object.keys(patch) as Array<keyof Profile>) {
      const value = patch[key];
      if (value === undefined) continue;
      if (FP_FIELDS.includes(key as ProfileField)) {
        working = patchField(working, key as ProfileField, value, release).profile;
      } else if (key === 'locks') {
        working.locks = { ...(value as Record<string, boolean>) };
      } else if (key === 'spoofing') {
        working.spoofing = { ...working.spoofing, ...(value as Record<string, boolean>) };
      } else {
        (working as unknown as Record<string, unknown>)[key as string] = value;
      }
    }
    const saved = ctx.profiles.save(working);
    ctx.log.info('环境已更新', { id: saved.id, name: saved.name });
    return { profile: saved, issues: validateProfile(saved, release) };
  });

  ipcMain.handle('profiles:set-lock', (_e, id: string, field: string, locked: boolean) => {
    const p = ctx.profiles.get(id);
    if (!p) throw new Error('环境不存在');
    if (!LOCKABLE_FIELDS.includes(field as ProfileField)) throw new Error('不可锁定的字段：' + field);
    const locks = { ...(p.locks ?? {}), [field]: locked };
    if (!locked) delete locks[field];
    return ctx.profiles.save({ ...p, locks });
  });

  ipcMain.handle('profiles:randomize', (_e, id: string, opts: { fields?: ProfileField[]; seed?: number } = {}) => {
    const p = ctx.profiles.get(id);
    if (!p) throw new Error('环境不存在');
    const release = currentRelease(ctx);
    let localeHint;
    if (p.proxyId && p.geoMatch) {
      const cfg = ctx.proxies.get(p.proxyId);
      if (cfg?.lastTest?.ok && cfg.lastTest.countryCode) {
        localeHint = localeFromExit({ countryCode: cfg.lastTest.countryCode, timezone: cfg.lastTest.timezone });
      }
    }
    const { profile, issues } = randomizeProfile(p, {
      kernel: release,
      fields: opts.fields,
      seed: opts.seed,
      localeHint,
      geoMatch: p.geoMatch,
    });
    const saved = ctx.profiles.save(profile);
    return { profile: saved, issues };
  });

  ipcMain.handle('profiles:preview', (_e, id: string) => {
    const p = ctx.profiles.get(id);
    if (!p) throw new Error('环境不存在');
    const release = currentRelease(ctx);
    const resolved = resolveKernel(ctx.paths, ctx.store, ctx.settings);
    const args = buildChromiumArgs(p, release, {
      userDataDir: profileDataDir(ctx.paths, p.id),
      extensionDirs: validExtensionDirs(ctx.settings.extensionDirs),
    });
    return {
      exePath: resolved?.exePath ?? null,
      args,
      preview: buildArgPreview(p, release, 0),
      issues: validateProfile(p, release),
    };
  });

  ipcMain.handle('profiles:delete', async (_e, id: string, opts: { wipeData?: boolean } = {}) => {
    const p = ctx.profiles.get(id);
    if (!p) throw new Error('环境不存在');
    if (ctx.launcher.isRunning(id)) await ctx.launcher.stop(id);
    if (opts.wipeData) {
      const dir = profileDataDir(ctx.paths, id);
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
    ctx.profiles.remove(id);
    ctx.log.info('环境已删除', { id, name: p.name, wipeData: Boolean(opts.wipeData) });
    return true;
  });

  ipcMain.handle('profiles:duplicate', (_e, id: string) => {
    const copy = ctx.profiles.duplicate(id);
    if (!copy) throw new Error('环境不存在');
    ctx.log.info('环境已复制', { from: id, to: copy.id });
    return copy;
  });

  ipcMain.handle(
    'profiles:batch-create',
    (
      _e,
      input: {
        count: number;
        prefix?: string;
        group?: string;
        proxyIds?: string[];
        startIndex?: number;
        startUrls?: string[];
      },
    ) => {
      const count = Math.max(1, Math.min(200, Math.floor(Number(input.count) || 1)));
      const release = currentRelease(ctx);
      const made: Profile[] = [];
      const startIndex = Math.max(1, Math.floor(Number(input.startIndex) || 0) || ctx.profiles.list().length + 1);
      for (let i = 0; i < count; i++) {
        let localeHint;
        const proxyId = input.proxyIds?.length ? input.proxyIds[i % input.proxyIds.length] : null;
        if (proxyId) {
          const cfg = ctx.proxies.get(proxyId);
          if (cfg?.lastTest?.ok && cfg.lastTest.countryCode) {
            localeHint = localeFromExit({ countryCode: cfg.lastTest.countryCode, timezone: cfg.lastTest.timezone });
          }
        }
        const { profile } = createProfile({
          name: `${input.prefix?.trim() || '环境'} ${startIndex + i}`,
          kernel: release,
          localeHint,
          geoMatch: ctx.settings.autoGeoMatch,
        });
        made.push(
          ctx.profiles.save({
            ...profile,
            group: input.group ?? '',
            proxyId,
            startUrls: dedupeUrls(input.startUrls ?? []),
            geoMatch: ctx.settings.autoGeoMatch,
          }),
        );
      }
      ctx.log.info('批量新建环境', { count: made.length });
      return made;
    },
  );

  ipcMain.handle('profiles:export', async (_e, ids?: string[]) => {
    const bundle = ctx.profiles.exportBundle(ids);
    const res = await dialog.showSaveDialog({
      title: '导出环境配置',
      defaultPath: `fingerprint-environments-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
    ctx.log.info('导出环境配置', { file: res.filePath, count: bundle.profiles.length });
    return { path: res.filePath, count: bundle.profiles.length };
  });

  ipcMain.handle('profiles:import', async (_e, strategy: 'skip' | 'overwrite' | 'duplicate' = 'duplicate') => {
    const res = await dialog.showOpenDialog({
      title: '导入环境配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const raw = readFileSync(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(raw);
    const result = ctx.profiles.importBundle(parsed, strategy);
    ctx.log.info('导入环境配置', { file: res.filePaths[0], ...result });
    return result;
  });

  ipcMain.handle('profiles:open-data-dir', async (_e, id: string) => {
    const dir = profileDataDir(ctx.paths, id);
    if (!existsSync(dir)) throw new Error('该环境还没有数据目录（未启动过）');
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('profiles:start', async (_e, id: string) => {
    const out = await ctx.launcher.start(id);
    return out;
  });

  ipcMain.handle('profiles:stop', async (_e, id: string) => {
    return ctx.launcher.stop(id);
  });

  ipcMain.handle('profiles:restart', async (_e, id: string) => {
    return ctx.launcher.restart(id);
  });

  ipcMain.handle('profiles:stop-all', async () => {
    await ctx.launcher.stopAll();
    return true;
  });

  /* -------------------------------------------------------------- proxies */

  ipcMain.handle('proxies:list', () => ctx.proxies.list());

  ipcMain.handle(
    'proxies:upsert',
    async (
      _e,
      input: {
        id?: string;
        name: string;
        protocol: 'http' | 'https' | 'socks5';
        host: string;
        port: number;
        username?: string;
        password?: string;
        note?: string;
      },
    ) => ctx.proxies.upsert(input),
  );

  ipcMain.handle('proxies:remove', (_e, id: string) => {
    // 解绑引用该代理的环境，避免启动时指向不存在的代理
    for (const p of ctx.profiles.list()) {
      if (p.proxyId === id) ctx.profiles.save({ ...p, proxyId: null });
    }
    return ctx.proxies.remove(id);
  });

  ipcMain.handle('proxies:test', async (_e, id: string) => {
    const cfg = ctx.proxies.get(id);
    if (!cfg) throw new Error('代理不存在');
    const upstream = await ctx.proxies.upstream(cfg);
    const result = await testProxyConfig(cfg, upstream, ctx.log);
    ctx.proxies.setLastTest(id, result);
    ctx.log.info('代理连通性测试完成', { id, ok: result.ok, ip: result.ip, latency: result.latencyMs });
    return result;
  });

  ipcMain.handle('proxies:probe-exit', async (_e, id: string) => {
    const cfg = ctx.proxies.get(id);
    if (!cfg) throw new Error('代理不存在');
    const upstream = await ctx.proxies.upstream(cfg);
    const forwarder = new LocalProxyForwarder(upstream, { log: ctx.log });
    try {
      const port = await forwarder.listen();
      return await probeExitViaProxy(port);
    } finally {
      forwarder.close();
    }
  });

  /* --------------------------------------------------------------- kernel */

  ipcMain.handle('kernel:catalog', () => ({
    releases: KERNEL_CATALOG,
    installed: listInstalled(ctx.paths, ctx.store),
    current: ctx.settings.kernelVersion,
    customPath: ctx.settings.customKernelPath,
    resolved: resolveKernel(ctx.paths, ctx.store, ctx.settings),
    kernelsDir: ctx.paths.kernelsDir,
    bundledDir: ctx.paths.bundledKernelDir,
  }));

  ipcMain.handle('kernel:install', async (e, version: string) => {
    const release = findRelease(version);
    if (!release) throw new Error('未知内核版本：' + version);
    const sender = e.sender;
    const install = await installKernel({
      release,
      paths: ctx.paths,
      store: ctx.store,
      log: ctx.log,
      allowTofu: true,
      onProgress: (p) => {
        try {
          if (!sender.isDestroyed()) sender.send('kernel:progress', p);
        } catch {
          /* 窗口可能已关闭 */
        }
      },
    });
    return install;
  });

  ipcMain.handle('kernel:remove', (_e, version: string) => {
    removeKernel(ctx.paths, ctx.store, version);
    return listInstalled(ctx.paths, ctx.store);
  });

  ipcMain.handle('kernel:apply-version', (_e, version: string) => {
    if (!findRelease(version)) throw new Error('未知内核版本：' + version);
    const saved = ctx.saveSettings({ ...ctx.settings, kernelVersion: version });
    ctx.settings = saved;
    return saved;
  });

  ipcMain.handle('kernel:pick-custom', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择内核可执行文件（chrome.exe）',
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const saved = ctx.saveSettings({ ...ctx.settings, customKernelPath: res.filePaths[0] });
    ctx.settings = saved;
    return res.filePaths[0];
  });

  ipcMain.handle('kernel:clear-custom', () => {
    const saved = ctx.saveSettings({ ...ctx.settings, customKernelPath: '' });
    ctx.settings = saved;
    return true;
  });

  /* --------------------------------------------------------------- window */

  const win = () => BrowserWindow.getAllWindows()[0];
  ipcMain.handle('window:minimize', () => win()?.minimize());
  ipcMain.handle('window:maximize-toggle', () => {
    const w = win();
    if (!w) return false;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return w.isMaximized();
  });
  ipcMain.handle('window:close', () => win()?.close());
  ipcMain.handle('window:is-maximized', () => win()?.isMaximized() ?? false);
}
