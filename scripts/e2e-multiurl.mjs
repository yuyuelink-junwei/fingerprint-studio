import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * 端到端：一个环境配置多个启动 URL 时，是否真的打开多个标签页。
 *
 *   1) 普通模式：多个 URL 作为命令行参数交给内核（内核自身按多个标签页打开）
 *   2) WebRTC 禁用模式：about:blank 起步 → 注入完成后 CDP 导航首个 URL + Target.createTarget 打开其余标签
 *
 * 注意：内核 headless（--headless=new）不支持多个 URL 目标（会报
 * "Multiple targets are not supported in headless mode"），所以这里必须用有界面模式。
 *
 * 用法：node scripts/e2e-multiurl.mjs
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

const dataDir = join(tmpdir(), `fp-e2e-multiurl-${Date.now()}`);
mkdirSync(dataDir, { recursive: true });
const paths = core.computePaths({ dataDir, bundledKernelDir: join(project, 'build', 'kernel') });
core.ensureDirs(paths);
const opened = await core.openStore(paths.dbFile);
core.initLogger(paths.logsDir, 'warn');
const settings = core.loadSettings(opened.store, dataDir);
const version = core.KERNEL_CATALOG.find((r) => existsSync(join(project, 'build', 'kernel', r.version, 'chrome.exe')))?.version;
if (!version) {
  console.error('build/kernel 下没有可用内核，请先 node scripts/download-kernel.mjs <version>');
  process.exit(1);
}
settings.kernelVersion = version;
const profiles = new core.ProfileRepo(opened.store);
const proxies = new core.ProxyRepo(opened.store);
const launcher = new core.runtime.Launcher({
  paths,
  store: opened.store,
  log: core.createLogger('e2e-multiurl'),
  settings: () => settings,
  profiles,
  proxies,
  emit: () => undefined,
});
const release = core.findRelease(version);
console.log('内核版本:', version);

const hits = new Set();
const server = createServer((req, res) => {
  hits.add(req.url);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>${req.url}</title><h1>${req.url}</h1>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const urls = [`http://127.0.0.1:${port}/a`, `http://127.0.0.1:${port}/b`, `http://127.0.0.1:${port}/c`];
const okAll = () => urls.every((u) => hits.has(new URL(u).pathname));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
};

try {
  // ---- 1) 普通模式 ----
  const { profile } = fp.createProfile({ name: '普通多 URL', kernel: release, geoMatch: false });
  Object.assign(profile, { os: 'windows', osVersion: '10.0.19045', webrtcMode: 'proxy-only', startUrls: urls, startUrl: urls[0] });
  profiles.create(profile);
  const out1 = await launcher.start(profile.id);
  await wait(9000);
  console.log('\n[1] 普通模式:', out1.ok ? 'ok' : out1.error, '| 命中', [...hits].sort().join(','), '\n');
  check('普通模式按顺序打开多个标签页', okAll(), [...hits].sort().join(','));
  await launcher.stop(profile.id);
  await wait(1000);

  // ---- 2) WebRTC 禁用模式 ----
  hits.clear();
  const { profile: p2 } = fp.createProfile({ name: '禁用 WebRTC 多 URL', kernel: release, geoMatch: false });
  Object.assign(p2, { os: 'windows', osVersion: '10.0.19045', webrtcMode: 'disabled', startUrls: urls, startUrl: urls[0] });
  profiles.create(p2);
  const out2 = await launcher.start(p2.id);
  await wait(10000);
  console.log('[2] WebRTC 禁用:', out2.ok ? 'ok' : out2.error, '| 命中', [...hits].sort().join(','), '\n');
  check('WebRTC 禁用模式注入后仍打开多个标签页', okAll(), [...hits].sort().join(','));
  await launcher.stop(p2.id);
} finally {
  server.close();
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* 忽略清理失败 */
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`结果：${results.length - failed.length} 通过，${failed.length} 失败`);
if (failed.length) process.exit(1);
