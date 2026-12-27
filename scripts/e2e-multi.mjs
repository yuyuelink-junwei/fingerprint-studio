import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

/**
 * 并发启动压力冒烟：同时拉起 N 个环境（headless），确认互相隔离、可全部关闭。
 *   node scripts/e2e-multi.mjs [count]
 */
const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const corePath = join(project, 'dist', 'core', 'index.cjs');
const core = await import(pathToFileURL(corePath).href);
const fp = core.fp;

const COUNT = Math.max(1, Number(process.argv[2] ?? 5));
const dataDir = join(tmpdir(), `fp-multi-${Date.now()}`);
mkdirSync(dataDir, { recursive: true });
const paths = core.computePaths({ dataDir, bundledKernelDir: join(project, 'build', 'kernel') });
core.ensureDirs(paths);

const opened = await core.openStore(paths.dbFile);
const settings = core.loadSettings(opened.store, dataDir);
const profiles = new core.ProfileRepo(opened.store);
const proxies = new core.ProxyRepo(opened.store);
const launcher = new core.runtime.Launcher({
  paths,
  store: opened.store,
  log: core.createLogger('multi'),
  settings: () => settings,
  profiles,
  proxies,
  emit: () => {},
});

const release = core.findRelease(settings.kernelVersion);
const made = [];
for (let i = 0; i < COUNT; i++) {
  const { profile } = fp.createProfile({ name: `并发 ${i + 1}`, kernel: release, geoMatch: false });
  profile.proxyId = null;
  profile.webrtcMode = 'default';
  profile.extraArgs = '--headless=new\n--disable-gpu';
  profiles.create(profile);
  made.push(profile);
}

console.log(`并发启动 ${COUNT} 个环境…`);
const t0 = Date.now();
const results = await Promise.all(made.map((p) => launcher.start(p.id)));
const started = results.filter((r) => r.ok).length;
console.log(`启动成功 ${started}/${COUNT}，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);

await new Promise((r) => setTimeout(r, 8000));
const running = launcher.list().length;
let dirs = 0;
for (const p of made) {
  const dir = join(paths.profilesDir, p.id);
  if (existsSync(dir)) {
    try {
      if (readdirSync(dir).length > 3) dirs += 1;
    } catch {
      /* ignore */
    }
  }
}
console.log(`8 秒后仍在运行：${running}/${COUNT}；各自数据目录已落盘：${dirs}/${COUNT}`);

// 校验各自 user-data-dir 互不相同
const uniqueDirs = new Set(launcher.list().map((e) => e.userDataDir)).size;
console.log(`user-data-dir 去重后数量：${uniqueDirs}`);

await launcher.stopAll();
await new Promise((r) => setTimeout(r, 3000));
const after = launcher.list().length;

try {
  opened.store.close();
} catch {
  /* ignore */
}

const ok = started === COUNT && running === COUNT && dirs === COUNT && uniqueDirs === COUNT && after === 0;
console.log(ok ? '\n并发测试通过' : `\n并发测试未全部通过（剩余运行 ${after}）`);

if (!ok) process.exit(1);
