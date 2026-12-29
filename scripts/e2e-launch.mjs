import { existsSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

/**
 * 端到端：真的用启动器拉起内核，验证参数下发、user-data-dir 隔离、进程跟踪与关闭。
 * 用 --headless 模式运行，避免弹窗打扰桌面。
 *   node scripts/e2e-launch.mjs
 */
const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const corePath = join(project, 'dist', 'core', 'index.cjs');
if (!existsSync(corePath)) {
  console.error('缺少 dist/core/index.cjs，请先执行 node scripts/build.mjs');
  process.exit(1);
}
const core = await import(pathToFileURL(corePath).href);
const fp = core.fp;

const dataDir = join(tmpdir(), `fp-e2e-${Date.now()}`);
mkdirSync(dataDir, { recursive: true });
const paths = core.computePaths({
  dataDir,
  bundledKernelDir: join(project, 'build', 'kernel'),
});
core.ensureDirs(paths);

const opened = await core.openStore(paths.dbFile);
core.initLogger(paths.logsDir, 'info');
const settings = core.loadSettings(opened.store, dataDir);
const profiles = new core.ProfileRepo(opened.store);
const proxies = new core.ProxyRepo(opened.store);

const events = [];
const launcher = new core.runtime.Launcher({
  paths,
  store: opened.store,
  log: core.createLogger('e2e'),
  settings: () => settings,
  profiles,
  proxies,
  emit: (e) => events.push(e),
});

const release = core.findRelease(settings.kernelVersion);
console.log(`内核版本: ${settings.kernelVersion} / 目录: ${paths.bundledKernelDir}`);

const { profile } = fp.createProfile({ name: 'E2E 直连环境', kernel: release, geoMatch: false });
profile.forceFlags = undefined;
profile.proxyId = null;
profile.webrtcMode = 'default';
profile.extraArgs = '--headless=new\n--disable-gpu';
profile.startUrls = ['about:blank'];
profile.startUrl = 'about:blank';
profiles.create(profile);

console.log(`环境 id=${profile.id} 种子=${profile.seed} os=${profile.os} ${profile.osVersion}`);

const outcome = await launcher.start(profile.id);
console.log('start =>', JSON.stringify({ ok: outcome.ok, error: outcome.error, pid: outcome.state?.pid, args: outcome.state?.args?.length }));

let alive = false;
let files = 0;
if (outcome.ok) {
  await new Promise((r) => setTimeout(r, 6000));
  alive = launcher.isRunning(profile.id);
  const udDir = join(paths.profilesDir, profile.id);
  if (existsSync(udDir)) {
    try {
      files = readdirSync(udDir).length;
    } catch {
      files = 0;
    }
  }
}

const stopRes = await launcher.stop(profile.id);
await new Promise((r) => setTimeout(r, 2500));
const stillRunning = launcher.isRunning(profile.id);

const checks = [
  { name: '启动成功', ok: outcome.ok === true },
  { name: '进程保持运行 6 秒', ok: alive },
  { name: '已创建独立 user-data-dir 并写入文件', ok: files > 3 },
  { name: '关闭后状态变为未运行', ok: stopRes.ok && !stillRunning },
  { name: '收到状态事件', ok: events.some((e) => e.type === 'status' && e.running === true) },
];

console.log('\n参数预览：');
for (const a of fp.buildArgPreview(profile, release, null)) {
  console.log(`  ${a.flag}=${a.value}   ${a.note ?? ''}`);
}

console.log('\n结果：');
let failed = 0;
for (const c of checks) {
  console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}`);
  if (!c.ok) failed += 1;
}
console.log(`  （user-data-dir 文件数：${files}，事件数：${events.length}）`);

// 清理临时数据
try {
  opened.store.close();
  rmSync(dataDir, { recursive: true, force: true });
} catch {
  /* ignore */
}

if (failed > 0 || !outcome.ok) {
  console.error(`\n端到端测试失败 ${failed} 项`);
  process.exit(1);
}
console.log('\n端到端测试通过');
