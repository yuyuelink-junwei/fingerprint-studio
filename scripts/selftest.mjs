import { existsSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { dirname, join } from 'node:path';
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
  assert(joined.includes('--disable-spoofing=audio,gpu'), '关闭项未正确拼装');
  assert(joined.includes('--user-data-dir=C:\\tmp\\ud'), '缺少 user-data-dir');
  assert(args[args.length - 1] === 'about:blank', '缺少启动 URL');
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

console.log(`\n结果：${pass} 通过，${fail} 失败`);
if (fail) {
  for (const f of failures) console.error(` - ${f.name}: ${f.message}`);
  process.exit(1);
}
