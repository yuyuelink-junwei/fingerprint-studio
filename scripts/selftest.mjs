import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * 核心逻辑自测（不依赖 electron）。
 * 运行前先 `node scripts/build.mjs`，或 `npm run selftest`（会先构建）。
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

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name} -> ${err.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name} -> ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg ?? '断言失败');
}

const release = core.findRelease('150.0.7871.186');

console.log('\n[1] 指纹随机与一致性');
check('500 个随机环境全部自洽', () => {
  for (let i = 0; i < 500; i++) {
    const { profile } = fp.createProfile({
      name: `t${i}`,
      kernel: release,
      geoMatch: false,
    });
    assert(profile.seed > 0 && profile.seed <= 2147483647, '种子越界');
    assert(fp.findOsVersion(profile.os, profile.osVersion), `系统版本不属于 ${profile.os}：${profile.osVersion}`);
    const tpl = core.osTemplate(profile.os);
    const ver = fp.findOsVersion(profile.os, profile.osVersion);
    assert(ver.cores.includes(profile.hardwareConcurrency), '核心数不在可信区间');
    assert(core.brandVersionMajor(profile.brandVersion) === release.major, '品牌版本与内核大版本不一致');
    assert(profile.acceptLang.split(',')[0] === profile.lang, 'accept-lang 与 lang 不一致');
  }
});

check('同一种子派生同一结果（可复现）', () => {
  const base = fp.emptyProfile('det');
  const a = fp.randomizeProfile(base, { kernel: release, seed: 123456, geoMatch: false });
  const b = fp.randomizeProfile(fp.emptyProfile('det'), { kernel: release, seed: 123456, geoMatch: false });
  assert(a.profile.os === b.profile.os, 'os 不一致');
  assert(a.profile.osVersion === b.profile.osVersion, 'osVersion 不一致');
  assert(a.profile.hardwareConcurrency === b.profile.hardwareConcurrency, '核心数不一致');
  assert(a.profile.timezone === b.profile.timezone, '时区不一致');
});

check('锁定字段重新随机后保持不变', () => {
  const { profile } = fp.createProfile({ name: 'lock', kernel: release, geoMatch: false });
  const locked = { ...profile, locks: { seed: true, osVersion: true, timezone: true } };
  const { profile: next } = fp.randomizeProfile(locked, { kernel: release, geoMatch: false });
  assert(next.seed === profile.seed, '锁定种子被改动');
  assert(next.osVersion === profile.osVersion, '锁定系统版本被改动');
  assert(next.timezone === profile.timezone, '锁定时区被改动');
});

check('窗口尺寸/核心数跟随系统版本模板', () => {
  const { profile } = fp.createProfile({ name: 'w', kernel: release, geoMatch: false });
  const ver = fp.findOsVersion(profile.os, profile.osVersion);
  assert(ver.windowSizes.some((s) => s.width === profile.windowSize.width), '窗口尺寸不在模板内');
});

check('语言与时区成对出现（不出现英语+巴西时区这种组合）', () => {
  for (let i = 0; i < 300; i++) {
    const { profile } = fp.createProfile({ name: 'loc' + i, kernel: release, geoMatch: false });
    const loc = core.localeForTimezone(profile.timezone);
    if (loc) assert(loc.lang === profile.lang, `时区 ${profile.timezone} 与语言 ${profile.lang} 不匹配`);
    assert(profile.acceptLang.split(',')[0] === profile.lang, 'accept-lang 与 lang 不一致');
  }
});

check('单独重新随机语言时，时区跟随语言', () => {
  const { profile } = fp.createProfile({ name: 'l1', kernel: release, geoMatch: false });
  const { profile: next } = fp.randomizeProfile(profile, { kernel: release, fields: ['lang'], geoMatch: false });
  const loc = core.localeForTimezone(next.timezone);
  if (loc) assert(loc.lang === next.lang, `换语言后时区未跟随：${next.lang} / ${next.timezone}`);
  assert(next.acceptLang.split(',')[0] === next.lang, '换语言后 accept-lang 未同步');
});

check('按代理出口匹配时区语言（geoMatch）', () => {
  const hint = core.localeForCountryCode('JP');
  const { profile } = fp.createProfile({ name: 'geo', kernel: release, geoMatch: true, localeHint: hint });
  assert(profile.lang === 'ja-JP', `geoMatch 未使用出口语言：${profile.lang}`);
  assert(hint.timezones.includes(profile.timezone), `geoMatch 未使用出口时区：${profile.timezone}`);
});

console.log('\n[2] 参数组装');
check('命令行参数齐全', () => {
  const { profile } = fp.createProfile({ name: 'args', kernel: release, geoMatch: false });
  profile.proxyId = 'p1';
  profile.webrtcMode = 'proxy-only';
  profile.spoofing = { font: true, audio: false, canvas: true, clientrects: true, gpu: false };
  const args = fp.buildChromiumArgs(profile, release, { proxyPort: 12345, userDataDir: 'C:\\tmp\\ud' });
  const joined = args.join(' ');
  assert(joined.includes(`--fingerprint=${profile.seed}`), '缺少 --fingerprint');
  assert(joined.includes(`--fingerprint-platform=${profile.os}`), '缺少 platform');
  assert(joined.includes('--fingerprint-platform-version'), '缺少 platform-version');
  assert(joined.includes('--fingerprint-brand='), '缺少 brand');
  assert(joined.includes('--fingerprint-hardware-concurrency='), '缺少并发数');
  assert(joined.includes(`--lang=${profile.lang}`), '缺少 lang');
  assert(joined.includes(`--accept-lang=`), '缺少 accept-lang');
  assert(joined.includes(`--timezone=${profile.timezone}`), '缺少 timezone');
  assert(joined.includes('--proxy-server=http://127.0.0.1:12345'), '代理未指向本地转发端口');
  assert(joined.includes('--disable-non-proxied-udp'), '缺少 WebRTC 防泄漏开关');
  assert(
    joined.includes('--disable-spoofing=' + fp.effectiveDisabledSpoofing(profile).join(',')),
    '关闭项未正确拼装：' + fp.effectiveDisabledSpoofing(profile).join(','),
  );
  assert(joined.includes('--user-data-dir=C:\\tmp\\ud'), '缺少 user-data-dir');
  assert(args[args.length - 1] === core.DEFAULT_START_URL, '缺少启动 URL（应为默认页）');
});

check('144 之前的内核使用旧 GPU 参数', () => {
  const old = core.findRelease('142.0.7444.175');
  const { profile } = fp.createProfile({ name: 'old', kernel: old, geoMatch: false });
  profile.spoofing = { font: true, audio: true, canvas: true, clientrects: true, gpu: false };
  const args = fp.buildChromiumArgs(profile, old, {});
  assert(args.join(' ').includes('--disable-gpu-fingerprint'), '旧内核应使用 --disable-gpu-fingerprint');
  assert(!args.join(' ').includes('--disable-spoofing'), '旧内核不应出现 --disable-spoofing');
});

console.log('\n[3] 矛盾检测');
check('Windows 7 + 新内核被拦截', () => {
  const p = fp.emptyProfile('w7');
  Object.assign(p, {
    seed: 42,
    os: 'windows',
    osVersion: '6.1.7601',
    brand: 'Chrome',
    brandVersion: release.version,
    hardwareConcurrency: 4,
    lang: 'en-US',
    acceptLang: 'en-US,en',
    timezone: 'America/New_York',
    proxyId: 'x',
  });
  const issues = fp.validateProfile(p, release);
  assert(issues.some((i) => i.field === 'osVersion' && i.level === 'error'), 'Win7 组合未报错');
});

check('品牌版本主版本不一致报错', () => {
  const { profile } = fp.createProfile({ name: 'bv', kernel: release, geoMatch: false });
  profile.brand = 'Edge';
  profile.brandVersion = '120.0.3000.100';
  const issues = fp.validateProfile(profile, release);
  assert(issues.some((i) => i.field === 'brandVersion' && i.level === 'error'), '未检测到品牌版本矛盾');
});

console.log('\n[4] 日志脱敏');
check('密码与 Cookie 被替换', () => {
  const line = 'proxy password=supersecret123 cookie=sessionid=abc Basic dXNlcjpwYXNzd29yZA==';
  const out = core.redact(line);
  assert(!out.includes('supersecret123'), '密码未被脱敏');
  assert(!out.includes('sessionid=abc'), 'Cookie 未被脱敏');
  assert(!out.includes('dXNlcjpwYXNzd29yZA=='), 'Basic 串未被脱敏');
});

console.log('\n[5] 存储');
await checkAsync('SQLite 写入/读取/删除', async () => {
  const dir = join(project, 'dist', '.selftest');
  const { rmSync, mkdirSync } = await import('node:fs');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const opened = await core.openStore(join(dir, 't.db'));
  const store = opened.store;
  assert(['sqlite', 'json'].includes(opened.backend), '未知后端');
  const repo = new core.ProfileRepo(store);
  const { profile } = fp.createProfile({ name: 'store', kernel: release, geoMatch: false });
  repo.create(profile);
  assert(repo.list().length === 1, '写入失败');
  assert(repo.get(profile.id)?.seed === profile.seed, '读取失败');
  const copy = repo.duplicate(profile.id);
  assert(copy && copy.id !== profile.id, '复制失败');
  repo.remove(profile.id);
  assert(repo.list().length === 1, '删除失败');
  store.close();
  console.log(`    （存储后端：${opened.backend}）`);
});

await checkAsync('导出/导入环境', async () => {
  const dir = join(project, 'dist', '.selftest2');
  const { rmSync, mkdirSync } = await import('node:fs');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const opened = await core.openStore(join(dir, 't.db'));
  const repo = new core.ProfileRepo(opened.store);
  const { profile } = fp.createProfile({ name: 'bundle', kernel: release, geoMatch: false });
  repo.create(profile);
  const bundle = repo.exportBundle();
  assert(!JSON.stringify(bundle).includes('passwordEnc'), '导出不应包含密码字段');
  const res = repo.importBundle(JSON.parse(JSON.stringify(bundle)), 'duplicate');
  assert(res.imported === 1, '导入数量不对');
  assert(repo.list().length === 2, '导入后数量不对');
  opened.store.close();
});

console.log('\n[6] 凭据加密');
await checkAsync('DPAPI/AES 加解密往返', async () => {
  const cipher = await core.protectSecret('p@ssw0rd-密码');
  assert(cipher.length > 0, '加密结果为空');
  assert(!cipher.includes('p@ssw0rd'), '密文里出现明文');
  const plain = await core.unprotectSecret(cipher);
  assert(plain === 'p@ssw0rd-密码', `解密结果不一致：${plain}`);
  console.log(`    （加密后端：${core.cryptoBackend()}）`);
});

console.log('\n[7] 代理认证转发');
await checkAsync('HTTP 上游：Basic 认证后隧道可用', async () => {
  // 回环目标服务器
  const target = createServer((s) => {
    s.on('data', (d) => s.write('ECHO:' + d.toString()));
  });
  const targetPort = await new Promise((r) => target.listen(0, '127.0.0.1', () => r(target.address().port)));

  // 需要认证的上游 HTTP 代理
  const upstream = createServer((client) => {
    let head = '';
    client.on('data', (d) => {
      head += d.toString('latin1');
      if (!head.includes('\r\n\r\n')) return;
      const line = head.split('\r\n')[0];
      const m = /^CONNECT ([^:\s]+):(\d+)/.exec(line);
      const auth = /Proxy-Authorization: Basic ([A-Za-z0-9+/=]+)/i.exec(head);
      const okAuth = auth && Buffer.from(auth[1], 'base64').toString() === 'user:p@ss';
      if (!okAuth) {
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
        return;
      }
      const up = connect(Number(m[2]), m[1], () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        client.pipe(up);
        up.pipe(client);
      });
      up.on('error', () => client.destroy());
    });
  });
  const upstreamPort = await new Promise((r) => upstream.listen(0, '127.0.0.1', () => r(upstream.address().port)));

  const forwarder = new core.LocalProxyForwarder({
    protocol: 'http',
    host: '127.0.0.1',
    port: upstreamPort,
    username: 'user',
    password: 'p@ss',
  });
  const port = await forwarder.listen();

  const result = await new Promise((resolve) => {
    const sock = connect(port, '127.0.0.1');
    const chunks = [];
    sock.on('connect', () => sock.write(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`));
    sock.on('data', (d) => {
      chunks.push(d.toString('latin1'));
      if (chunks.join('').includes('200 Connection Established') && !sock.__sent) {
        sock.__sent = true;
        sock.write('PING');
      }
      if (chunks.join('').includes('ECHO:PING')) {
        sock.destroy();
        resolve('ok');
      }
    });
    sock.on('error', () => resolve('error'));
    setTimeout(() => resolve('timeout'), 5000);
  });
  forwarder.close();
  target.close();
  upstream.close();
  assert(result === 'ok', `隧道结果异常：${result}`);
});

await checkAsync('HTTP 上游：密码错误必须失败而不是直连', async () => {
  const target = createServer((s) => s.on('data', (d) => s.write('ECHO:' + d)));
  const targetPort = await new Promise((r) => target.listen(0, '127.0.0.1', () => r(target.address().port)));
  const upstream = createServer((client) => {
    client.once('data', () => {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    });
  });
  const upstreamPort = await new Promise((r) => upstream.listen(0, '127.0.0.1', () => r(upstream.address().port)));
  const forwarder = new core.LocalProxyForwarder({
    protocol: 'http',
    host: '127.0.0.1',
    port: upstreamPort,
    username: 'user',
    password: 'wrong',
  });
  const port = await forwarder.listen();
  const result = await new Promise((resolve) => {
    const sock = connect(port, '127.0.0.1');
    sock.on('connect', () => sock.write(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`));
    sock.on('data', (d) => {
      const txt = d.toString('latin1');
      resolve(txt.includes('502') ? 'blocked' : 'unexpected:' + txt.slice(0, 40));
      sock.destroy();
    });
    sock.on('error', () => resolve('blocked'));
    setTimeout(() => resolve('timeout'), 5000);
  });
  forwarder.close();
  target.close();
  upstream.close();
  assert(result === 'blocked', `错误密码时未阻断：${result}`);
});

await checkAsync('SOCKS5 上游：账号密码认证后隧道可用', async () => {
  const target = createServer((s) => s.on('data', (d) => s.write('ECHO:' + d.toString())));
  const targetPort = await new Promise((r) => target.listen(0, '127.0.0.1', () => r(target.address().port)));

  const socks = createServer((client) => {
    let stage = 'greet';
    let pending = Buffer.alloc(0);

    const parse = () => {
      if (stage === 'greet') {
        if (pending.length < 2) return;
        const n = pending[1];
        if (pending.length < 2 + n) return;
        pending = pending.subarray(2 + n);
        client.write(Buffer.from([0x05, 0x02]));
        stage = 'auth';
        parse();
        return;
      }
      if (stage === 'auth') {
        if (pending.length < 2) return;
        const ulen = pending[1];
        const userEnd = 2 + ulen;
        if (pending.length < userEnd + 1) return;
        const plen = pending[userEnd];
        if (pending.length < userEnd + 1 + plen) return;
        const user = pending.subarray(2, userEnd).toString();
        const pass = pending.subarray(userEnd + 1, userEnd + 1 + plen).toString();
        pending = pending.subarray(userEnd + 1 + plen);
        if (user === 'suser' && pass === 'spass') {
          client.write(Buffer.from([0x01, 0x00]));
          stage = 'connect';
          parse();
        } else {
          client.write(Buffer.from([0x01, 0x01]));
          client.destroy();
        }
        return;
      }
      if (stage === 'connect') {
        if (pending.length < 4) return;
        const atyp = pending[3];
        let hostLen;
        if (atyp === 0x01) hostLen = 4;
        else if (atyp === 0x03) hostLen = 1 + (pending[4] ?? 0);
        else if (atyp === 0x04) hostLen = 16;
        else {
          client.destroy();
          return;
        }
        if (pending.length < 4 + hostLen + 2) return;
        const host =
          atyp === 0x01
            ? pending.subarray(4, 8).join('.')
            : atyp === 0x03
              ? pending.subarray(5, 5 + pending[4]).toString()
              : '::1';
        const port = pending.readUInt16BE(4 + hostLen);
        pending = pending.subarray(4 + hostLen + 2);
        stage = 'done';
        const rest = pending;
        pending = Buffer.alloc(0);
        const up = connect(port, host, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          if (rest.length) up.write(rest);
          client.pipe(up);
          up.pipe(client);
        });
        up.on('error', () => client.destroy());
        return;
      }
    };

    client.on('data', (d) => {
      if (stage === 'done') return;
      pending = Buffer.concat([pending, d]);
      parse();
    });
  });
  const socksPort = await new Promise((r) => socks.listen(0, '127.0.0.1', () => r(socks.address().port)));

  const forwarder = new core.LocalProxyForwarder({
    protocol: 'socks5',
    host: '127.0.0.1',
    port: socksPort,
    username: 'suser',
    password: 'spass',
  });
  const port = await forwarder.listen();
  const result = await new Promise((resolve) => {
    const sock = connect(port, '127.0.0.1');
    const chunks = [];
    sock.on('connect', () => sock.write(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`));
    sock.on('data', (d) => {
      chunks.push(d.toString('latin1'));
      const joined = chunks.join('');
      if (joined.includes('200 Connection Established') && !sock.__sent) {
        sock.__sent = true;
        sock.write('PING');
      }
      if (joined.includes('ECHO:PING')) {
        sock.destroy();
        resolve('ok');
      }
    });
    sock.on('error', () => resolve('error'));
    setTimeout(() => resolve('timeout'), 5000);
  });
  forwarder.close();
  target.close();
  socks.close();
  assert(result === 'ok', `SOCKS5 隧道结果异常：${result}`);
});

console.log('\n[8] 内核默认版本 / WebRTC 禁用 / 自定义 DNS');
check('默认内核为 158.0.8127.107，且 150 已标记弃用', () => {
  assert(core.defaultRelease().version === '158.0.8127.107', 'defaultRelease 应为 158');
  assert(core.KERNEL_CATALOG[0].version === '158.0.8127.107', '清单首项应为 158');
  const r150 = core.findRelease('150.0.7871.186');
  assert(Boolean(r150?.deprecated), '150 应带 deprecated 说明');
  assert(core.findRelease('158.0.8127.107').sha256 === 'c075b5a28cb07cf1729bd3d85768c8839b839b4202d70e50a030ac41b367056f', '158 的 SHA-256 应为实测锁定值');
  assert(core.defaultSettings('X').kernelVersion === '158.0.8127.107', '默认设置的内核版本应为 158');
});
check('旧设置里残留 150 时会自动迁移到 158', () => {
  const store = { get: () => ({ id: 'app', kernelVersion: '150.0.7871.186', customKernelPath: '', dataDir: 'D' }), put: () => undefined };
  const s = core.loadSettings(store, 'D');
  assert(s.kernelVersion === '158.0.8127.107', '应迁移为 158，实际 ' + s.kernelVersion);
  const custom = { get: () => ({ id: 'app', kernelVersion: '150.0.7871.186', customKernelPath: 'C:\\my\\chrome.exe', dataDir: 'D' }), put: () => undefined };
  assert(core.loadSettings(custom, 'D').kernelVersion === '150.0.7871.186', '指定了自定义内核时不应改写版本');
});
check('新建环境默认：DNS 系统默认、WebRTC 仅走代理', () => {
  const { profile } = fp.createProfile({ name: 'd', kernel: core.defaultRelease(), geoMatch: false });
  assert(profile.dnsMode === 'auto' && profile.dnsTemplate === '', 'dns 默认值不对');
  assert(profile.webrtcMode === 'proxy-only', 'webrtc 默认值不对');
});
check('WebRTC=disabled：加 --remote-debugging-pipe 并以 about:blank 起步', () => {
  const { profile } = fp.createProfile({ name: 'w', kernel: core.defaultRelease(), geoMatch: false });
  profile.webrtcMode = 'disabled';
  profile.proxyId = null;
  profile.startUrls = ['https://ping0.cc/'];
  profile.startUrl = 'https://ping0.cc/';
  const args = fp.buildChromiumArgs(profile, core.defaultRelease(), { userDataDir: 'C:\\ud' });
  assert(args.includes('--remote-debugging-pipe'), '应包含 --remote-debugging-pipe');
  assert(args[args.length - 1] === 'about:blank', '最后一个参数应为 about:blank，实际 ' + args[args.length - 1]);
  assert(!args.includes('https://ping0.cc/'), '不应把启动 URL 直接作为命令行参数');
  profile.webrtcMode = 'proxy-only';
  const normal = fp.buildChromiumArgs(profile, core.defaultRelease(), { userDataDir: 'C:\\ud' });
  assert(!normal.some((a) => a.startsWith('--remote-debugging')), '普通模式不应打开调试通道');
  assert(normal[normal.length - 1] === 'https://ping0.cc/', '普通模式应直接带启动 URL');
});
check('DoH 模板校验', () => {
  assert(core.isValidDohTemplate('https://dns.alidns.com/dns-query') === true, '合法 https 模板应通过');
  assert(core.isValidDohTemplate('http://dns.alidns.com/dns-query') === false, 'http 应被拒绝');
  assert(core.isValidDohTemplate('dns.alidns.com/dns-query') === false, '缺协议应被拒绝');
  assert(core.isValidDohTemplate('') === false && core.isValidDohTemplate('https://a b/') === false, '空或含空白应被拒绝');
  assert(core.DOH_PRESETS.length >= 5 && core.DOH_PRESETS.every((p) => core.isValidDohTemplate(p.template)), '预设模板必须全部合法');
});
check('自定义 DNS 写入 / 清除用户数据目录 Local State', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fp-dns-test-'));
  try {
    core.applyDnsToUserData(dir, 'doh', 'https://dns.alidns.com/dns-query');
    let state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8'));
    assert(state.dns_over_https.mode === 'secure' && state.dns_over_https.templates === 'https://dns.alidns.com/dns-query', '本地状态未写入 secure 模板');
    // 已有其它字段时不能破坏
    state.someOtherKey = { keep: true };
    core.applyDnsToUserData(dir, 'doh', 'https://doh.pub/dns-query');
    state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8'));
    assert(state.dns_over_https.templates === 'https://doh.pub/dns-query', '切换模板失败');
    core.applyDnsToUserData(dir, 'system', '');
    state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8'));
    assert(state.dns_over_https.mode === 'off' && !('templates' in state.dns_over_https), '切回系统默认时应关闭 DoH');
    core.applyDnsToUserData(dir, 'doh', 'not-a-url');
    state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8'));
    assert(state.dns_over_https.mode === 'off', '非法模板不应写入 secure');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
check('矛盾检测：DoH 模板非法为 error，旧内核给出弃用提示', () => {
  const { profile } = fp.createProfile({ name: 'v', kernel: core.defaultRelease(), geoMatch: false });
  profile.dnsMode = 'doh';
  profile.dnsTemplate = 'ftp://bad';
  let issues = fp.validateProfile(profile, core.defaultRelease());
  assert(issues.some((i) => i.field === 'dnsTemplate' && i.level === 'error'), '非法模板应报 error');
  profile.dnsTemplate = 'https://dns.google/dns-query';
  issues = fp.validateProfile(profile, core.defaultRelease());
  assert(!issues.some((i) => i.field === 'dnsTemplate' && i.level === 'error'), '合法模板不应报 error');
  const old = fp.validateProfile(profile, core.findRelease('150.0.7871.186'));
  assert(old.some((i) => i.field === 'kernel' && i.message.includes('Crashpad_NotConnectedToHandler')), '旧内核应提示崩溃缺陷');
});

console.log('\n[9] UA 版本对齐（启发式检测）/ DNS 自动 DoH');
check('默认把 UA 版本对齐到启发式检测上限，并用 --user-agent 覆盖 UA 字符串', () => {
  const rel = core.defaultRelease();
  const { profile } = fp.createProfile({ name: 'ua', kernel: rel, geoMatch: false });
  assert(profile.brand === 'Chrome', '内核大版本高于探针上限时应默认使用 Chrome 品牌');
  const ceiling = `${fp.UA_VERSION_CEILING}.0.0.0`;
  assert(profile.brandVersion === ceiling, `默认品牌版本应对齐到 ${ceiling}，实际 ${profile.brandVersion}`);
  const args = fp.buildChromiumArgs(profile, rel, { userDataDir: 'C:\\ud' });
  assert(args.includes(`--fingerprint-brand-version=${ceiling}`), '品牌版本参数未对齐');
  const ua = args.find((a) => a.startsWith('--user-agent='));
  assert(Boolean(ua), '缺少 --user-agent 覆盖');
  assert(ua.includes(`Chrome/${ceiling}`), 'UA 字符串里的 Chrome 版本未对齐：' + ua);
  assert(!ua.includes(`Chrome/${rel.major}.`), 'UA 字符串仍带内核大版本');
  const issues = fp.validateProfile(profile, rel).filter((i) => i.field === 'brandVersion');
  assert(issues.length === 0, '默认对齐状态不应报 brandVersion 问题：' + JSON.stringify(issues));
});
check('UA 版本高于内核报错；改回内核版本后不再覆盖 --user-agent', () => {
  const rel = core.defaultRelease();
  const { profile } = fp.createProfile({ name: 'ua2', kernel: rel, geoMatch: false });
  const bad = { ...profile, brandVersion: `${rel.major + 1}.0.0.0` };
  assert(
    fp.validateProfile(bad, rel).some((i) => i.field === 'brandVersion' && i.level === 'error'),
    '高于内核大版本应报 error',
  );
  const follow = { ...profile, brandVersion: rel.version };
  const args = fp.buildChromiumArgs(follow, rel, {});
  assert(!args.some((a) => a.startsWith('--user-agent=')), '跟随内核版本时不应覆盖 --user-agent');
  assert(
    !fp.validateProfile(follow, rel).some((i) => i.field === 'brandVersion' && i.level === 'error'),
    '跟随内核版本不应报 error',
  );
});
check('realignBrandVersion 只迁移“跟随内核”的旧数据', () => {
  const rel = core.defaultRelease();
  const p = fp.emptyProfile('old');
  p.seed = 12345;
  p.brand = 'Chrome';
  p.brandVersion = rel.version;
  assert(fp.realignBrandVersion(p, rel) === `${fp.UA_VERSION_CEILING}.0.0.0`, '旧数据应迁移到对齐版本');
  p.brandVersion = `${fp.UA_VERSION_CEILING}.0.0.0`;
  assert(fp.realignBrandVersion(p, rel) === null, '已对齐的数据不应重复迁移');
  assert(fp.realignBrandVersion(p, core.findRelease('150.0.7871.186')) === null, '内核未超上限时不应迁移');
});
await checkAsync('DNS：doh 模式校验模板并回退默认，auto 模式按 fake-ip 探测决定', async () => {
  const forced = await core.resolveDnsForLaunch({ dnsMode: 'doh', dnsTemplate: 'https://dns.google/dns-query' });
  assert(forced.mode === 'doh' && forced.template === 'https://dns.google/dns-query', 'doh 模式未使用自定义模板');
  assert(!forced.note, '合法模板不应产生回退提示');
  const fallback = await core.resolveDnsForLaunch({ dnsMode: 'doh', dnsTemplate: 'ftp://bad' });
  assert(fallback.mode === 'doh' && fallback.template === core.DEFAULT_DOH_TEMPLATE, '非法模板应回退到默认 DoH');
  assert(Boolean(fallback.note), '非法模板应给出提示');
  const probe = await core.probeFakeIpDns(800);
  assert(typeof probe.fakeIp === 'boolean', '探测结果格式不对');
  const auto = await core.resolveDnsForLaunch({ dnsMode: 'auto', dnsTemplate: '' });
  if (probe.fakeIp) {
    assert(auto.mode === 'doh' && auto.template === core.DEFAULT_DOH_TEMPLATE, 'fake-ip 环境应自动改用 DoH');
    assert(Boolean(auto.note), 'fake-ip 自动切换应给出提示');
  } else {
    assert(auto.mode === 'system', '正常 DNS 环境应沿用系统解析');
  }
});

console.log('\n[10] 预定义 / 自定义启动 URL（多选）');
check('预设表覆盖 Kernoq 博客、购物、影视、音乐、AI 平台', () => {
  const urls = core.URL_PRESETS.map((p) => p.url);
  assert(urls.includes('https://blog.kernoq.top'), '缺少 Kernoq 博客');
  for (const must of ['https://mail.google.com', 'https://dash.cloudflare.com', 'https://muse.ai', 'https://chatgpt.com', 'https://claude.ai', 'https://gemini.google.com']) {
    assert(urls.includes(must), '缺少预设 ' + must);
  }
  for (const g of ['购物', '影视', '音乐']) {
    assert(core.URL_PRESETS.filter((p) => p.group === g).length >= 3, `「${g}」分组预设过少`);
  }
  assert(new Set(core.URL_PRESETS.map((p) => p.id)).size === core.URL_PRESETS.length, '预设 id 重复');
  assert(core.URL_PRESETS.every((p) => core.isValidStartUrl(p.url)), '存在非法预设 URL');
});
check('URL 规整 / 校验 / 去重', () => {
  assert(core.normalizeUrl('blog.kernoq.top') === 'https://blog.kernoq.top/', '缺协议应补 https://');
  assert(core.normalizeUrl('about:blank') === 'about:blank', 'about:blank 应原样保留');
  assert(core.normalizeUrl('javascript:alert(1)') === '', '非 http(s) 协议应被拒绝');
  assert(core.normalizeUrl('') === '', '空串应返回空串');
  assert(core.isValidStartUrl('https://example.com') === true && core.isValidStartUrl('ftp://x') === false, 'isValidStartUrl 判断不对');
  const deduped = core.dedupeUrls(['https://a.com', 'https://a.com', '', 'https://b.com']);
  assert(deduped.length === 2 && deduped[0] === 'https://a.com' && deduped[1] === 'https://b.com', '去重保序不对');
});
check('多 URL：普通模式按顺序作为多个标签参数；WebRTC 禁用模式仍以 about:blank 起步', () => {
  const rel = core.defaultRelease();
  const { profile } = fp.createProfile({ name: 'multi-url', kernel: rel, geoMatch: false });
  const urls = ['https://blog.kernoq.top', 'https://chatgpt.com', 'https://claude.ai'];
  const args = fp.buildChromiumArgs({ ...profile, startUrls: urls, startUrl: urls[0] }, rel, {});
  assert(args.slice(-3).join('|') === urls.join('|'), '多个 URL 未按顺序追加：' + args.slice(-3).join('|'));
  const disabled = fp.buildChromiumArgs({ ...profile, startUrls: urls, startUrl: urls[0], webrtcMode: 'disabled' }, rel, {});
  assert(disabled[disabled.length - 1] === 'about:blank', '禁用模式仍应以 about:blank 起步');
  assert(!disabled.some((a) => urls.includes(a)), '禁用模式不应把 URL 直接放命令行');
  const issues = fp.validateProfile({ ...profile, startUrls: ['https://ok.com', 'javascript:alert(1)'], startUrl: 'https://ok.com' }, rel);
  assert(issues.some((i) => i.field === 'startUrls' && i.level === 'error'), '非法启动 URL 应报 error');
});

console.log('\n[11] 手动加载扩展（--load-extension）');
check('扩展目录校验与 --load-extension 参数拼装', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fp-ext-selftest-'));
  try {
    const good = join(dir, 'good');
    mkdirSync(good);
    writeFileSync(join(good, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Good Ext', version: '1.2.3' }));
    const bad = join(dir, 'bad');
    mkdirSync(bad);
    assert(core.runtime.isValidExtensionDir(good) === true, '含 manifest.json 的目录应有效');
    assert(core.runtime.isValidExtensionDir(bad) === false, '无 manifest.json 的目录应无效');
    assert(core.runtime.isValidExtensionDir(dir) === false, '父目录应无效');
    assert(core.runtime.validExtensionDirs([good, bad, '', 'C:\\不存在的目录']).join('|') === good, '应过滤掉无效目录');
    const info = core.runtime.readExtensionInfo(good);
    assert(info && info.name === 'Good Ext' && info.version === '1.2.3', 'readExtensionInfo 读取有误');
    const rel = core.defaultRelease();
    const { profile } = fp.createProfile({ name: 'ext', kernel: rel, geoMatch: false });
    const args = fp.buildChromiumArgs(profile, rel, { extensionDirs: [good] });
    assert(args.includes('--load-extension=' + good), '缺少 --load-extension 参数');
    const none = fp.buildChromiumArgs(profile, rel, {});
    assert(!none.some((a) => a.startsWith('--load-extension=')), '未配置扩展时不应出现 --load-extension');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
check('启动 URL 支持 chrome:// 内置页面与 Google / 商店预设', () => {
  assert(core.isValidStartUrl('chrome://extensions') === true, 'chrome://extensions 应作为合法启动 URL');
  assert(core.normalizeUrl('chrome://extensions') === 'chrome://extensions', 'chrome:// 应原样保留');
  const urls = core.URL_PRESETS.map((p) => p.url);
  for (const must of ['https://accounts.google.com', 'https://chromewebstore.google.com', 'chrome://extensions']) {
    assert(urls.includes(must), '缺少预设 ' + must);
  }
});

console.log('\n[12] 中文渲染修复：非 Windows 平台强制关闭字体伪装');
check('macos / linux 平台自动追加 --disable-spoofing=font，Windows 不追加', () => {
  const rel = core.defaultRelease();
  const { profile } = fp.createProfile({ name: 'zh', kernel: rel, geoMatch: false });
  const win = { ...profile, os: 'windows', spoofing: { ...profile.spoofing, font: true } };
  const winArgs = fp.buildChromiumArgs(win, rel, {});
  assert(!winArgs.some((a) => a.startsWith('--disable-spoofing=font') || a.includes(',font') || a.includes('font,')), 'Windows 平台不应强制关闭字体伪装');
  for (const os of ['macos', 'linux']) {
    const p = { ...profile, os, spoofing: { ...profile.spoofing, font: true } };
    const args = fp.buildChromiumArgs(p, rel, {});
    const d = args.find((a) => a.startsWith('--disable-spoofing='));
    assert(Boolean(d) && d.split('=')[1].split(',').includes('font'), `${os} 平台应强制关闭 font：${d}`);
    assert(fp.effectiveDisabledSpoofing(p).includes('font'), 'effectiveDisabledSpoofing 应含 font');
    const preview = fp.buildArgPreview(p, rel, null);
    assert(preview.some((x) => x.flag === '--disable-spoofing' && x.value.split(',').includes('font')), '参数预览也应显示 font');
  }
  const p2 = { ...profile, os: 'macos', spoofing: { ...profile.spoofing, font: true, gpu: false } };
  const d2 = fp.effectiveDisabledSpoofing(p2);
  assert(d2.filter((k) => k === 'font').length === 1 && d2.includes('gpu'), '应保留原有 gpu 并只添加一次 font');
});

console.log(`\n结果：${pass} 通过，${fail} 失败`);
if (fail) {
  for (const f of failures) console.error(` - ${f.name}: ${f.message}`);
  process.exit(1);
}
