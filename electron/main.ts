import { app, BrowserWindow, Menu, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppContext } from './context';
import { openStore, type DocStore } from './core/db';
import { createLogger, initLogger, setLogLevel } from './core/logger';
import { computePaths, ensureDirs, type AppPaths } from './core/paths';
import { loadSettings, saveSettings } from './core/settings';
import { ProfileRepo } from './core/profiles';
import { ProxyRepo } from './core/proxies';
import { UA_VERSION_CEILING, realignBrandVersion } from './core/fingerprint';
import { DEFAULT_START_URL } from './core/url-presets';
import { Launcher } from './core/launch';
import type { AppSettings } from './core/types';
import { registerIpc } from './ipc';

/** 显示名（安装包/快捷方式/窗口标题）；exe 与安装目录保持 ASCII 名 KernoQ，避免非 ASCII 路径问题 */
const APP_DISPLAY_NAME = 'KernoQ指纹浏览器';
app.setName('KernoQ');

/**
 * 数据目录迁移：旧版（FingerprintStudio）→ 新版（KernoQ）。
 * app.getPath('userData') 依赖 app name，改名后默认会指向新目录；
 * 这里在 ready 之前把旧目录整体改名过去，老用户的环境/代理/Cookie 不会丢。
 */
if (process.env.FP_SMOKE !== '1') {
  const appDataDir = app.getPath('appData');
  const legacyDir = join(appDataDir, 'FingerprintStudio');
  const currentDir = join(appDataDir, 'KernoQ');
  if (!existsSync(currentDir) && existsSync(legacyDir)) {
    try {
      renameSync(legacyDir, currentDir);
    } catch {
      /* 迁移失败时保留旧目录，下面仍按新目录启动（用户可手动改数据目录） */
    }
  }
  app.setPath('userData', currentDir);
}

/** FP_SMOKE=1：使用临时数据目录并在自检后自动退出（用于打包产物验收） */
const SMOKE = process.env.FP_SMOKE === '1';
if (SMOKE) {
  app.setPath('userData', join(tmpdir(), `fp-smoke-${Date.now()}`));
  app.disableHardwareAcceleration();
}

const DEV_URL = process.env.VITE_DEV_SERVER_URL ?? '';

let mainWindow: BrowserWindow | null = null;
let ctx: AppContext | null = null;
let quitting = false;
const log = createLogger('main');

interface BootConfig {
  dataDir?: string;
}

function bootFile(): string {
  return join(app.getPath('userData'), 'bootstrap.json');
}

function readBoot(): BootConfig {
  const file = bootFile();
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as BootConfig;
  } catch {
    return {};
  }
}

function writeBoot(cfg: BootConfig): void {
  const file = bootFile();
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
}

function bundledKernelDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'kernel');
  if (process.env.FP_KERNEL_DIR) return process.env.FP_KERNEL_DIR;
  // 开发/未打包运行时 app.getAppPath() 可能指向 dist 或脚本所在目录，逐个候选探测
  const candidates = [
    join(app.getAppPath(), 'build', 'kernel'),
    join(app.getAppPath(), '..', 'build', 'kernel'),
    join(__dirname, '..', 'build', 'kernel'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

async function bootstrap(): Promise<AppContext> {
  const userData = app.getPath('userData');
  const boot = readBoot();
  const dataDir = boot.dataDir?.trim() || join(userData, 'data');

  const paths: AppPaths = computePaths({ dataDir, bundledKernelDir: bundledKernelDir() });
  ensureDirs(paths);

  const opened = await openStore(paths.dbFile);
  const store: DocStore = opened.store;

  initLogger(paths.logsDir, 'info');
  const logger = createLogger('app');
  if (opened.warning) logger.warn(opened.warning);

  let settings: AppSettings = loadSettings(store, dataDir);
  setLogLevel(settings.logLevel ?? 'info');
  if (settings.dataDir !== dataDir) {
    settings = saveSettings(store, { ...settings, dataDir });
  }

  const profiles = new ProfileRepo(store);
  const proxies = new ProxyRepo(store);

  // UA 版本对齐迁移：旧环境保存的是“品牌版本 = 内核版本”（158.x）。
  // 内核大版本高于启发式检测探针上限时，UA 声明这么新的版本会被判定
  // “UA 版本 ↔ 启发式检测版本差 ≥ 2 个大版本”，这里一次性改写成对齐版本。
  const kernelMajor = Number.parseInt(String(settings.kernelVersion).split('.')[0] ?? '', 10) || 0;
  if (kernelMajor > UA_VERSION_CEILING) {
    const releaseForAlign = {
      version: settings.kernelVersion,
      major: kernelMajor,
      url: '',
      fileName: '',
      supportsGpuVendorArgs: false,
      supportsDisableSpoofing: true,
    };
    let migrated = 0;
    for (const p of profiles.list()) {
      const aligned = realignBrandVersion(p, releaseForAlign);
      if (aligned && aligned !== p.brandVersion) {
        profiles.save({ ...p, brandVersion: aligned });
        migrated += 1;
      }
    }
    if (migrated > 0) {
      logger.info(`UA 声明版本已对齐启发式检测上限 ${UA_VERSION_CEILING}：${migrated} 个环境`);
    }
  }

  // 默认启动页迁移：旧环境的默认值是 about:blank，现在默认改为 KernoQ 的检测页 https://ippure.com。
  // 只迁移“没有显式 startUrls、且 startUrl 为空或 about:blank”的环境，用户自己选过的站点不动。
  {
    let migrated = 0;
    for (const p of profiles.list()) {
      const explicit = Array.isArray(p.startUrls) && p.startUrls.length > 0;
      const legacy = (p.startUrl ?? '').trim();
      if (!explicit && (!legacy || legacy === 'about:blank')) {
        profiles.save({ ...p, startUrls: [DEFAULT_START_URL], startUrl: DEFAULT_START_URL });
        migrated += 1;
      }
    }
    if (migrated > 0) {
      logger.info(`默认启动页已改为 ${DEFAULT_START_URL}：${migrated} 个环境`);
    }
  }

  const broadcast = (channel: string, payload: unknown) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send(channel, payload);
    }
  };

  const launcher = new Launcher({
    paths,
    store,
    log: createLogger('launcher'),
    settings: () => ctxForSettings.settings,
    profiles,
    proxies,
    emit: (evt) => broadcast('event:launcher', evt),
  });

  const ctxForSettings: AppContext = {
    store,
    paths,
    settings,
    backend: opened.backend,
    backendWarning: opened.warning,
    bootFile: bootFile(),
    profiles,
    proxies,
    launcher,
    log: logger,
    saveSettings: (next) => saveSettings(store, next),
    broadcast,
    setDataDir: (dir: string) => {
      try {
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        writeBoot({ dataDir: dir });
        return { ok: true, restartRequired: true };
      } catch (err) {
        return { ok: false, error: (err as Error).message, restartRequired: false };
      }
    },
  };
  return ctxForSettings;
}

/**
 * 冒烟自检：确认渲染层已渲染、preload 桥接可用、IPC 往返通、数据库已打开。
 * 打包后执行 `set FP_SMOKE=1 && FingerprintStudio.exe` 做一次快速验证，退出码 0 表示通过。
 */
async function runSmoke(): Promise<void> {
  const steps: string[] = [];
  const step = (s: string): void => {
    steps.push(s);
    log.info('smoke: ' + s);
  };
  const emit = (payload: Record<string, unknown>): void => {
    const line = 'SMOKE_RESULT ' + JSON.stringify(payload);
    console.log(line);
    try {
      writeFileSync(join(app.getPath('userData'), 'smoke.json'), line, 'utf8');
    } catch {
      /* 写不进也不影响输出 */
    }
  };

  const w = mainWindow;
  if (!w) {
    emit({ ok: false, reason: 'window missing' });
    app.exit(1);
    return;
  }

  // 硬超时：自检不允许把进程挂死
  const guard = setTimeout(() => {
    emit({ ok: false, reason: 'timeout', steps });
    app.exit(5);
  }, 25000);

  w.webContents.on('console-message' as never, (...args: unknown[]) => {
    console.log('[renderer] ' + String(args[1] ?? '') + ': ' + String(args[2] ?? ''));
  });
  w.webContents.on('did-fail-load' as never, (...args: unknown[]) => {
    step('did-fail-load ' + String(args[1] ?? '') + ' ' + String(args[2] ?? '') + ' ' + String(args[3] ?? ''));
  });

  try {
    w.webContents.on('did-start-loading' as never, () => step('did-start-loading'));
    w.webContents.on('dom-ready' as never, () => step('dom-ready'));
    w.webContents.on('did-finish-load' as never, () => step('did-finish-load'));
    w.webContents.on('render-process-gone' as never, (...a: unknown[]) => step('render-process-gone ' + String(a[1] ?? '')));
    step('url=' + w.webContents.getURL());

    step('wait-loaded');
    // 事件可能已经在 loadFile 完成时触发过，改为轮询 readyState，避免错过事件后白等
    for (let i = 0; i < 20; i++) {
      const state = await Promise.race([
        w.webContents.executeJavaScript('document.readyState', true) as Promise<string>,
        new Promise<string>((resolve) => setTimeout(() => resolve('poll-timeout'), 2000)),
      ]);
      step('readyState=' + state);
      if (state === 'complete' || state === 'interactive') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    step('loaded');

    const script = `(async () => {
      const out = {
        bridge: typeof window.fp === 'object',
        nav: !!document.querySelector('.sidebar'),
        navItems: document.querySelectorAll('.nav-item').length,
        title: (document.querySelector('.brand span') || {}).textContent || '',
        htmlLength: document.body ? document.body.innerHTML.length : 0,
        info: null,
        meta: null,
        error: null
      };
      try {
        const info = await window.fp.app.info();
        out.info = {
          version: info.version,
          backend: info.dbBackend,
          kernel: info.kernel.version,
          resolved: info.kernel.resolved ? info.kernel.resolved.source : null
        };
        const meta = await window.fp.app.meta();
        out.meta = { os: meta.osTemplates.length, langs: meta.langs.length, tz: meta.timezones.length };
      } catch (e) {
        out.error = String((e && e.message) || e);
      }
      try {
        await document.fonts.ready;
        out.fonts = {
          loaded: [...document.fonts].filter((f) => f.status === 'loaded').length,
          noto: document.fonts.check("13px 'Noto Sans SC Variable'"),
          family: getComputedStyle(document.body).fontFamily
        };
      } catch (e2) {
        out.fontsError = String(e2);
      }
      return out;
    })()`;

    const report = (await Promise.race([
      w.webContents.executeJavaScript(script, true),
      new Promise((_, reject) => setTimeout(() => reject(new Error('executeJavaScript 超时')), 12000)),
    ])) as Record<string, any>;

    step('reported');
    try {
      // 冒烟模式顺便截图，便于人工核对中文渲染是否正常
      const shotDir = process.env.FP_SHOT_DIR || app.getPath('userData');
      const shot1 = await w.webContents.capturePage();
      writeFileSync(join(shotDir, 'shot-env.png'), shot1.toPNG());
      await w.webContents.executeJavaScript(
        `(() => { const items = document.querySelectorAll('.nav-item'); if (items[2]) items[2].click(); return items.length; })()`,
        true,
      );
      await new Promise((r) => setTimeout(r, 900));
      const shot2 = await w.webContents.capturePage();
      writeFileSync(join(shotDir, 'shot-settings.png'), shot2.toPNG());
      steps.push('screenshots-saved');
    } catch (e) {
      steps.push('screenshot-failed:' + (e as Error).message);
    }
    const ok = Boolean(report.bridge && report.nav && report.info && report.meta && !report.error);
    clearTimeout(guard);
    emit({ ok, report, steps });
    app.exit(ok ? 0 : 2);
  } catch (err) {
    clearTimeout(guard);
    emit({ ok: false, error: (err as Error).message, steps });
    app.exit(3);
  }
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    // 使用界面内自带的自绘标题栏（最小化/最大化/关闭按钮），去掉系统原生标题栏与边框，避免出现两套窗口控制按钮
    frame: false,
    backgroundColor: '#0e1117',
    title: APP_DISPLAY_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (DEV_URL) {
    await mainWindow.loadURL(DEV_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    await mainWindow.loadFile(join(__dirname, 'renderer', 'index.html'));
  }

  if (SMOKE) {
    await runSmoke();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      ctx = await bootstrap();
      registerIpc(ctx);
      log.info('启动器已就绪', {
        dataDir: ctx.paths.dataDir,
        backend: ctx.backend,
        kernelVersion: ctx.settings.kernelVersion,
        packaged: app.isPackaged,
      });
      await createWindow();
    } catch (err) {
      log.error('启动失败', { error: (err as Error).message, stack: (err as Error).stack });
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', async (e) => {
    if (quitting) return;
    if (!ctx) return;
    const running = ctx.launcher.list();
    if (running.length === 0) {
      quitting = true;
      return;
    }
    e.preventDefault();
    quitting = true;
    log.info('退出前关闭所有运行中的环境', { count: running.length });
    try {
      await ctx.launcher.stopAll();
    } catch {
      /* 忽略退出时的清理异常 */
    }
    app.quit();
  });

  process.on('uncaughtException', (err) => {
    log.error('未捕获异常', { error: err.message, stack: err.stack });
  });
  process.on('unhandledRejection', (reason) => {
    log.error('未处理的 Promise 拒绝', { reason: String(reason) });
  });
}
