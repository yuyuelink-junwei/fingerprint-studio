import { connect } from 'node:net';
import { localeForCountryCode, LOCALES, type LocaleTemplate } from './templates';

/**
 * 出口 IP 探测：通过本地转发端口请求 ip-api，得到出口 IP 与归属地。
 * 必须经代理探测——直连探测拿到的是本机 IP，没有意义。
 */

export interface ExitInfo {
  ip: string;
  country: string;
  countryCode: string;
  region: string;
  city: string;
  timezone: string;
  latencyMs: number;
}

interface IpApiResponse {
  status?: string;
  message?: string;
  query?: string;
  country?: string;
  countryCode?: string;
  regionName?: string;
  city?: string;
  timezone?: string;
}

/** 通过本地代理端口发一次绝对地址 GET（与浏览器走同一条链路，可验证认证是否生效） */
function httpGetViaProxy(
  proxyPort: number,
  url: string,
  timeoutMs = 12000,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const sock = connect({ host: '127.0.0.1', port: proxyPort, timeout: timeoutMs });
    let buf = '';
    let settled = false;
    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      try {
        sock.destroy();
      } catch {
        /* ignore */
      }
      if (err) reject(err);
    };
    sock.once('connect', () => {
      sock.write(
        [
          `GET ${url} HTTP/1.1`,
          `Host: ${u.host}`,
          'Accept: application/json',
          'User-Agent: FingerprintStudio/1.0',
          'Connection: close',
          '',
          '',
        ].join('\r\n'),
      );
    });
    sock.on('data', (d) => {
      buf += d.toString('utf8');
    });
    sock.on('end', () => {
      if (settled) return;
      const idx = buf.indexOf('\r\n\r\n');
      const statusLine = buf.slice(0, buf.indexOf('\r\n'));
      const status = Number(statusLine.split(' ')[1] ?? 0);
      const body = idx >= 0 ? buf.slice(idx + 4) : '';
      settled = true;
      resolve({ status, body });
    });
    sock.on('timeout', () => {
      done(new Error('出口探测超时'));
      reject(new Error('出口探测超时'));
    });
    sock.on('error', (err) => {
      done(err);
      reject(err);
    });
  });
}

/** 通过代理查询出口信息。失败抛异常，由调用方决定是否阻止启动（文档 5）。 */
export async function probeExitViaProxy(proxyPort: number): Promise<ExitInfo> {
  const started = Date.now();
  const fields = 'status,message,query,country,countryCode,regionName,city,timezone';
  let body: string;
  try {
    const res = await httpGetViaProxy(proxyPort, `http://ip-api.com/json/?fields=${fields}`);
    if (res.status !== 200) throw new Error(`ip-api 返回 HTTP ${res.status}`);
    body = res.body;
  } catch (err) {
    // 备用探测：只取 IP
    const res2 = await httpGetViaProxy(proxyPort, 'http://ifconfig.me/ip');
    const ip = res2.body.trim().split(/\s+/)[0] ?? '';
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) throw err;
    return {
      ip,
      country: '',
      countryCode: '',
      region: '',
      city: '',
      timezone: '',
      latencyMs: Date.now() - started,
    };
  }

  let json: IpApiResponse = {};
  try {
    json = JSON.parse(body) as IpApiResponse;
  } catch {
    throw new Error('出口探测返回内容无法解析');
  }
  if (json.status && json.status !== 'success') {
    throw new Error(`出口探测失败：${json.message ?? '未知原因'}`);
  }
  return {
    ip: json.query ?? '',
    country: json.country ?? '',
    countryCode: json.countryCode ?? '',
    region: json.regionName ?? '',
    city: json.city ?? '',
    timezone: json.timezone ?? '',
    latencyMs: Date.now() - started,
  };
}

/** 出口归属地 → 区域模板（用于自动匹配时区/语言） */
export function localeFromExit(info: { countryCode?: string; timezone?: string }): LocaleTemplate | undefined {
  const byCode = info.countryCode ? localeForCountryCode(info.countryCode) : undefined;
  if (byCode) {
    if (info.timezone && byCode.timezones.includes(info.timezone)) return byCode;
    return byCode;
  }
  if (info.timezone) {
    const hit = LOCALES.find((l) => l.timezones.includes(info.timezone!));
    if (hit) return hit;
  }
  return undefined;
}
