import { createServer, connect, type Server, type Socket } from 'node:net';
import type { Logger } from './logger';

/**
 * 本地代理转发器。
 *
 * 背景（文档 2 与 4.2）：fingerprint-chromium 的 --proxy-server 不支持代理账号密码认证。
 * 因此启动器为每个环境在 127.0.0.1 上起一个本地 HTTP 代理端口，浏览器只看到本地端口，
 * 真正的上游认证（HTTP Basic / SOCKS5 RFC1929）由这一层注入。
 *
 * 失败策略（文档 5）：上游连不通时返回 502 并断开，绝不回退直连。
 */

export interface UpstreamProxy {
  protocol: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface ForwarderStats {
  totalConnections: number;
  activeConnections: number;
  failedConnections: number;
  bytesUp: number;
  bytesDown: number;
}

const CONNECT_TIMEOUT = 15000;

function closeAll(...socks: Array<Socket | undefined>): void {
  for (const s of socks) {
    try {
      s?.destroy();
    } catch {
      /* ignore */
    }
  }
}

/** 通过 HTTP/HTTPS 上游建立 CONNECT 隧道 */
function httpConnectTunnel(
  upstream: UpstreamProxy,
  targetHost: string,
  targetPort: number,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = connect({ host: upstream.host, port: upstream.port, timeout: CONNECT_TIMEOUT });
    let done = false;
    const fail = (err: Error) => {
      if (done) return;
      done = true;
      closeAll(sock);
      reject(err);
    };
    sock.once('error', fail);
    sock.once('timeout', () => fail(new Error('上游代理连接超时')));
    sock.once('connect', () => {
      const headers = [
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
        `Host: ${targetHost}:${targetPort}`,
        'Proxy-Connection: Keep-Alive',
      ];
      if (upstream.username) {
        const token = Buffer.from(`${upstream.username}:${upstream.password ?? ''}`).toString('base64');
        headers.push(`Proxy-Authorization: Basic ${token}`);
      }
      sock.write(headers.join('\r\n') + '\r\n\r\n');
    });
    let buf = '';
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('latin1');
      const idx = buf.indexOf('\r\n\r\n');
      if (idx < 0) {
        if (buf.length > 32 * 1024) fail(new Error('上游代理响应异常'));
        return;
      }
      sock.off('data', onData);
      const statusLine = buf.slice(0, buf.indexOf('\r\n'));
      const code = Number(statusLine.split(' ')[1] ?? 0);
      if (code === 200) {
        done = true;
        sock.setTimeout(0);
        resolve(sock);
      } else {
        const hint =
          code === 407 ? '（上游要求认证，请检查账号密码或确认该代理是否需要 IP 白名单）' : '';
        fail(new Error(`上游代理拒绝 CONNECT：${statusLine}${hint}`));
      }
    };
    sock.on('data', onData);
  });
}

/** SOCKS5 握手 + 认证 + CONNECT */
function socks5Connect(
  upstream: UpstreamProxy,
  targetHost: string,
  targetPort: number,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = connect({ host: upstream.host, port: upstream.port, timeout: CONNECT_TIMEOUT });
    let done = false;
    const fail = (err: Error) => {
      if (done) return;
      done = true;
      closeAll(sock);
      reject(err);
    };
    sock.once('error', fail);
    sock.once('timeout', () => fail(new Error('SOCKS5 上游连接超时')));
    sock.once('connect', () => {
      const methods = upstream.username ? [0x00, 0x02] : [0x00];
      sock.write(Buffer.from([0x05, methods.length, ...methods]));
    });

    type Phase = 'greeting' | 'auth' | 'connect';
    let phase: Phase = 'greeting';

    const onData = (chunk: Buffer) => {
      if (phase === 'greeting') {
        if (chunk.length < 2) return;
        const method = chunk[1];
        if (method === 0x02) {
          if (!upstream.username) {
            fail(new Error('SOCKS5 上游要求账号密码，但配置里没有填写'));
            return;
          }
          const user = Buffer.from(upstream.username, 'utf8');
          const pass = Buffer.from(upstream.password ?? '', 'utf8');
          const auth = Buffer.concat([
            Buffer.from([0x01, user.length]),
            user,
            Buffer.from([pass.length]),
            pass,
          ]);
          phase = 'auth';
          sock.write(auth);
          return;
        }
        if (method === 0x00) {
          sendConnect();
          return;
        }
        fail(new Error(`SOCKS5 上游不接受可用认证方式（method=0x${method.toString(16)}）`));
        return;
      }
      if (phase === 'auth') {
        if (chunk.length < 2) return;
        if (chunk[1] !== 0x00) {
          fail(new Error('SOCKS5 账号密码认证失败'));
          return;
        }
        sendConnect();
        return;
      }
      // connect 应答
      if (chunk.length < 4) return;
      const rep = chunk[1];
      if (rep !== 0x00) {
        const map: Record<number, string> = {
          1: '服务器故障',
          2: '规则不允许',
          3: '网络不可达',
          4: '主机不可达',
          5: '连接被拒绝',
          6: 'TTL 过期',
          7: '不支持的命令',
          8: '不支持的地址类型',
        };
        fail(new Error(`SOCKS5 CONNECT 失败：${map[rep] ?? 'rep=' + rep}`));
        return;
      }
      done = true;
      sock.off('data', onData);
      sock.setTimeout(0);
      resolve(sock);
    };

    function sendConnect(): void {
      phase = 'connect';
      const ipv4 = /^(\d+\.\d+\.\d+\.\d+)$/.exec(targetHost);
      let addr: Buffer;
      if (ipv4) {
        addr = Buffer.concat([Buffer.from([0x01]), Buffer.from(ipv4[1].split('.').map((n) => parseInt(n, 10)))]);
      } else {
        const hostBuf = Buffer.from(targetHost, 'utf8');
        addr = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
      }
      const portBuf = Buffer.from([0x00, 0x00]);
      portBuf.writeUInt16BE(targetPort, 0);
      sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addr, portBuf]));
    }

    sock.on('data', onData);
  });
}

/** 按上游类型选择隧道实现 */
export function openUpstreamTunnel(
  upstream: UpstreamProxy,
  targetHost: string,
  targetPort: number,
): Promise<Socket> {
  if (upstream.protocol === 'socks5') return socks5Connect(upstream, targetHost, targetPort);
  return httpConnectTunnel(upstream, targetHost, targetPort);
}

/** 解析请求行里的目标地址 */
function parseTarget(requestLine: string, hostHeader?: string): { host: string; port: number; absolute: boolean; path: string } | null {
  const parts = requestLine.split(/\s+/);
  if (parts.length < 2) return null;
  const method = parts[0].toUpperCase();
  const target = parts[1];
  if (method === 'CONNECT') {
    const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(target);
    if (!m) return null;
    return { host: m[1].replace(/^\[|\]$/g, ''), port: parseInt(m[2], 10), absolute: false, path: '' };
  }
  const m = /^https?:\/\/([^/:]+)(?::(\d+))?(.*)$/.exec(target);
  if (m) {
    const host = m[1];
    const port = m[2] ? parseInt(m[2], 10) : target.startsWith('https://') ? 443 : 80;
    return { host, port, absolute: true, path: m[3] || '/' };
  }
  if (hostHeader) {
    const hm = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(hostHeader.trim());
    if (hm) {
      return { host: hm[1].replace(/^\[|\]$/g, ''), port: hm[2] ? parseInt(hm[2], 10) : 80, absolute: false, path: target };
    }
  }
  return null;
}

export class LocalProxyForwarder {
  private server: Server | null = null;
  private _port = 0;
  private stats: ForwarderStats = {
    totalConnections: 0,
    activeConnections: 0,
    failedConnections: 0,
    bytesUp: 0,
    bytesDown: 0,
  };
  private log?: Logger;

  constructor(
    private upstream: UpstreamProxy,
    opts: { log?: Logger } = {},
  ) {
    this.log = opts.log;
  }

  get port(): number {
    return this._port;
  }

  getStats(): ForwarderStats {
    return { ...this.stats };
  }

  async listen(): Promise<number> {
    if (this.server) return this._port;
    this.server = createServer((socket) => this.handle(socket));
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      this.server!.once('error', onError);
      // 只监听回环地址（文档 5：本地服务只监听 127.0.0.1）
      this.server!.listen(0, '127.0.0.1', () => {
        this.server!.off('error', onError);
        const addr = this.server!.address();
        this._port = typeof addr === 'object' && addr ? addr.port : 0;
        this.log?.info('本地代理已启动', { port: this._port, upstream: `${this.upstream.protocol}://${this.upstream.host}:${this.upstream.port}` });
        resolve();
      });
    });
    return this._port;
  }

  close(): void {
    this.server?.close();
    this.server = null;
    this._port = 0;
  }

  private handle(client: Socket): void {
    this.stats.totalConnections += 1;
    this.stats.activeConnections += 1;
    client.setTimeout(0);

    let head = '';
    let handled = false;

    const cleanup = () => {
      this.stats.activeConnections = Math.max(0, this.stats.activeConnections - 1);
    };

    const fail = (code: number, reason: string) => {
      this.stats.failedConnections += 1;
      this.log?.warn('代理连接失败', { reason });
      try {
        if (!client.destroyed) {
          client.end(
            `HTTP/1.1 ${code} ${reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
          );
        }
      } catch {
        /* ignore */
      }
      closeAll(client);
      cleanup();
    };

    const onData = (chunk: Buffer) => {
      if (handled) return;
      head += chunk.toString('latin1');
      const idx = head.indexOf('\r\n\r\n');
      if (idx < 0) {
        if (head.length > 64 * 1024) fail(431, 'Request Header Too Large');
        return;
      }
      handled = true;
      client.off('data', onData);

      const body = head.slice(idx + 4);
      const lines = head.slice(0, idx).split('\r\n');
      const requestLine = lines[0] ?? '';
      const headerLines = lines.slice(1);
      const hostHeader = headerLines.find((l) => l.toLowerCase().startsWith('host:'))?.slice(5);
      const target = parseTarget(requestLine, hostHeader);
      if (!target) {
        fail(400, 'Bad Request');
        return;
      }

      openUpstreamTunnel(this.upstream, target.host, target.port)
        .then((upstreamSock) => {
          this.log?.debug('隧道建立', { host: target.host, port: target.port });
          if (requestLine.toUpperCase().startsWith('CONNECT')) {
            client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: FP-Forwarder\r\n\r\n');
          } else {
            // 绝对地址请求：改写成 origin-form 再发往隧道
            const methodPath = requestLine.replace(/^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|TRACE)\s+https?:\/\/[^/]+\/?/, '$1 /').replace(/^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|TRACE)\s+https?:\/\/[^/]+/, '$1 /');
            const filtered = headerLines.filter((l) => {
              const k = l.toLowerCase();
              return !k.startsWith('proxy-connection') && !k.startsWith('proxy-authorization');
            });
            const rebuilt = [methodPath, ...filtered].join('\r\n') + '\r\n\r\n' + body;
            upstreamSock.write(rebuilt);
          }

          client.on('data', (d) => {
            this.stats.bytesUp += d.length;
          });
          upstreamSock.on('data', (d) => {
            this.stats.bytesDown += d.length;
          });

          client.pipe(upstreamSock);
          upstreamSock.pipe(client);
          const destroyBoth = () => {
            closeAll(client, upstreamSock);
            cleanup();
          };
          client.on('error', destroyBoth);
          upstreamSock.on('error', destroyBoth);
          client.on('close', destroyBoth);
          upstreamSock.on('close', destroyBoth);
        })
        .catch((err: Error) => {
          fail(502, 'Proxy Connect Failed');
          this.log?.warn('上游认证或连接失败', { host: target.host, port: target.port, error: err.message });
        });
    };

    client.on('data', onData);
    client.on('error', () => {
      cleanup();
      closeAll(client);
    });
    client.on('close', () => {
      cleanup();
    });
  }
}
