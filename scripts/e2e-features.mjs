import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * 端到端：验证本次新增的三个功能在真实内核上生效
 *   1) WebRTC 禁用（webrtcMode=disabled）：经 stdio CDP 管道注入，页面脚本看到 RTCPeerConnection 调用即抛 NotSupportedError
 *   2) 自定义 DNS（dnsMode=doh）：Local State 写入 dns_over_https，内核日志/ Local State 体现 secure 模式
 *   3) 重启（launcher.restart）：运行中先关闭旧进程再拉起新进程，PID 变化、状态先降后升
 *
 * 用法：node scripts/e2e-features.mjs [layout: 158|150]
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

const dataDir = join(tmpdir(), `fp-e2e-features-${Date.now()}`);
mkdirSync(dataDir, { recursive: true });
const paths = core.computePaths({ dataDir, bundledKernelDir: join(project, 'build', 'kernel') });
core.ensureDirs(paths);

const opened = await core.openStore(paths.dbFile);
core.initLogger(paths.logsDir, 'info');
const settings = core.loadSettings(opened.store, dataDir);
// 选一个存在的内核版本
const version = core.KERNEL_CATALOG.find((r) => existsSync(join(project, 'build', 'kernel', r.version, 'chrome.exe')))?.version;
if (!version) {
  console.error('build/kernel 下没有可用内核，请先 node scripts/download-kernel.mjs <version>');
  process.exit(1);
}
settings.kernelVersion = version;
const profiles = new core.ProfileRepo(opened.store);
const proxies = new core.ProxyRepo(opened.store);
const events = [];
const launcher = new core.runtime.Launcher({
  paths,
  store: opened.store,
  log: core.createLogger('e2e-features'),
  settings: () => settings,
  profiles,
  proxies,
  emit: (e) => events.push(e),
});

const release = core.findRelease(version);
console.log('内核版本:', version);

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
}

// ---------------- 1. WebRTC 禁用 + 自定义 DNS ----------------
{
  const { profile } = fp.createProfile({ name: 'WebRTC 禁用测试', kernel: release, geoMatch: false });
  profile.proxyId = null;
  profile.webrtcMode = 'disabled';
  profile.extraArgs = '--headless=new\n--disable-gpu';
  profile.startUrls = ['about:blank'];
  profile.startUrl = 'about:blank';
  profile.dnsMode = 'doh';
  profile.dnsTemplate = 'https://dns.google/dns-query';
  profiles.create(profile);

  const out = await launcher.start(profile.id);
  console.log('\n[1] WebRTC 禁用 + DoH 启动:', out.ok ? 'ok' : out.error);
  let probe = null;
  let dnsState = null;
  if (out.ok) {
    try {
      // 通过启动器的 WebRTC 管道做一次页面求值：确认注入脚本已生效
      const g = launcher['live'].get(profile.id)?.guard;
      const sid = g?.primaryPageSession();
      if (g && sid) {
        // 页面脚本在启动前已执行完毕，用一个新文档触发 addScriptToEvaluateOnNewDocument
        const dataUrl = 'data:text/html,' + encodeURIComponent(
          '<script>window.__probe = JSON.stringify({ rtcType: typeof RTCPeerConnection, throws: (function(){ try { new RTCPeerConnection(); return "constructed"; } catch (e) { return e.name; } })() });</script>',
        );
        await g.send('Page.navigate', { url: dataUrl }, sid);
        await new Promise((r) => setTimeout(r, 1200));
        const ev = await g.send('Runtime.evaluate', { expression: 'window.__probe', returnByValue: true }, sid);
        // send() 返回的是 CDP 响应里的 result 对象：{ result: { type, value } }
        const inner = ev.result;
        probe = inner && typeof inner === 'object' ? inner.value : undefined;
      }
      dnsState = core.readDohFromUserData(join(paths.profilesDir, profile.id));
    } catch (err) {
      console.error('  求值失败:', err.message);
    }
    await launcher.stop(profile.id);
    await new Promise((r) => setTimeout(r, 1200));
  }
  check('启动成功', out.ok === true, out.error ?? '');
  let parsed = null;
  try {
    parsed = JSON.parse(probe);
  } catch {
    /* ignore */
  }
  check('注入脚本先于页面脚本执行：RTCPeerConnection 调用抛出 NotSupportedError', parsed?.throws === 'NotSupportedError', probe ?? '(无结果)');
  check('RTCPeerConnection 仍为 function（不破坏存在性检测）', parsed?.rtcType === 'function', parsed?.rtcType ?? '');
  check('Local State 写入自定义 DoH 模板', dnsState?.mode === 'secure' && dnsState?.templates === 'https://dns.google/dns-query', JSON.stringify(dnsState));
  check('关闭后状态归零', !launcher.isRunning(profile.id));
}

// ---------------- 2. 重启 ----------------
{
  const { profile } = fp.createProfile({ name: '重启测试', kernel: release, geoMatch: false });
  profile.proxyId = null;
  profile.webrtcMode = 'default';
  profile.extraArgs = '--headless=new\n--disable-gpu';
  profile.startUrls = ['about:blank'];
  profile.startUrl = 'about:blank';
  profiles.create(profile);
  const first = await launcher.start(profile.id);
  const pid1 = first.state?.pid;
  await new Promise((r) => setTimeout(r, 2500));
  const pidBefore = launcher['live'].get(profile.id)?.entry.pid;
  const restarted = await launcher.restart(profile.id);
  await new Promise((r) => setTimeout(r, 2500));
  const pidAfter = launcher['live'].get(profile.id)?.entry.pid;
  const aliveAfter = launcher.isRunning(profile.id);
  console.log('\n[2] 重启:', restarted.ok ? 'ok' : restarted.error, `pid ${pidBefore} -> ${pidAfter}`);
  check('重启成功', restarted.ok === true, restarted.error ?? '');
  check('重启后 PID 变化且进程存活', Boolean(pidAfter) && pidAfter !== pidBefore && aliveAfter, `${pidBefore} -> ${pidAfter}`);
  check('重启产生 stopped+status(true) 事件', events.some((e) => e.type === 'stopped') && events.filter((e) => e.type === 'status' && e.running === true).length >= 2);
  await launcher.stop(profile.id);
  await new Promise((r) => setTimeout(r, 1000));
}

// ---------------- 3. 未运行环境直接重启 = 启动 ----------------
{
  const { profile } = fp.createProfile({ name: '未运行重启测试', kernel: release, geoMatch: false });
  profile.proxyId = null;
  profile.webrtcMode = 'default';
  profile.extraArgs = '--headless=new\n--disable-gpu';
  profile.startUrls = ['about:blank'];
  profile.startUrl = 'about:blank';
  profiles.create(profile);
  const r = await launcher.restart(profile.id);
  check('未运行的环境“重启”会直接启动', r.ok === true && launcher.isRunning(profile.id));
  await launcher.stop(profile.id);
}

try {
  opened.store.close();
} catch {
  /* ignore */
}
console.log('\n结果:');
const failed = results.filter((r) => !r.ok).length;
console.log(`  ${results.length - failed} 通过，${failed} 失败`);
try {
  rmSync(dataDir, { recursive: true, force: true });
} catch {
  /* ignore */
}
process.exit(failed > 0 ? 1 : 0);
