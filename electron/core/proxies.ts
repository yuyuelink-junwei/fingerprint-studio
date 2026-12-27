import type { DocStore } from './db';
import { probeExitViaProxy } from './geo';
import { LocalProxyForwarder, type UpstreamProxy } from './proxy';
import type { Logger } from './logger';
import { protectSecret, unprotectSecret, isSecretStored } from './dpapi';
import type { ProxyConfig, ProxyProtocol, ProxyTestResult } from './types';
import { uuid } from './util';

/** 渲染层可见的代理视图：不含密码，只告知是否已设置 */
export interface SafeProxy {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
  hasPassword: boolean;
  note: string;
  createdAt: number;
  updatedAt: number;
  lastTest?: ProxyTestResult;
}

export interface ProxyInput {
  id?: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  /** 明文密码；留空表示不修改已有密码 */
  password?: string;
  note?: string;
}

export function toSafe(p: ProxyConfig): SafeProxy {
  return {
    id: p.id,
    name: p.name,
    protocol: p.protocol,
    host: p.host,
    port: p.port,
    username: p.username,
    hasPassword: isSecretStored(p.passwordEnc),
    note: p.note ?? '',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    lastTest: p.lastTest,
  };
}

export class ProxyRepo {
  constructor(private store: DocStore) {}

  raw(): ProxyConfig[] {
    return this.store.list<ProxyConfig>('proxies');
  }

  list(): SafeProxy[] {
    return this.raw()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(toSafe);
  }

  get(id: string): ProxyConfig | undefined {
    return this.store.get<ProxyConfig>('proxies', id);
  }

  /** 保存（新增或更新），密码用 DPAPI 加密后落地 */
  async upsert(input: ProxyInput): Promise<SafeProxy> {
    const host = String(input.host ?? '').trim();
    const port = Number(input.port);
    if (!host) throw new Error('代理主机不能为空');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('代理端口必须是 1-65535 的整数');
    const now = Date.now();
    const existing = input.id ? this.get(input.id) : undefined;
    let passwordEnc = existing?.passwordEnc ?? '';
    if (input.password !== undefined && input.password !== '') {
      passwordEnc = await protectSecret(input.password);
    } else if (input.password === '' && existing) {
      // 显式传空串表示清空密码
      passwordEnc = '';
    }
    const doc: ProxyConfig = {
      id: existing?.id ?? uuid(),
      name: (input.name ?? '').trim() || `${host}:${port}`,
      protocol: input.protocol,
      host,
      port,
      username: String(input.username ?? ''),
      passwordEnc,
      note: input.note ?? '',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastTest: existing?.lastTest,
    };
    this.store.put('proxies', doc);
    return toSafe(doc);
  }

  remove(id: string): boolean {
    return this.store.remove('proxies', id);
  }

  setLastTest(id: string, result: ProxyTestResult): void {
    const p = this.get(id);
    if (!p) return;
    this.store.put('proxies', { ...p, lastTest: result, updatedAt: Date.now() });
  }

  /** 取出明文凭据用于建立上游连接；失败返回空密码 */
  async credentials(p: ProxyConfig): Promise<{ username: string; password: string }> {
    const password = p.passwordEnc ? await unprotectSecret(p.passwordEnc) : '';
    return { username: p.username ?? '', password };
  }

  async upstream(p: ProxyConfig): Promise<UpstreamProxy> {
    const { username, password } = await this.credentials(p);
    return {
      protocol: p.protocol,
      host: p.host,
      port: p.port,
      username: username || undefined,
      password: username ? password : undefined,
    };
  }
}

/** 代理连通性测试：起临时转发端口 → 经它探测出口 IP → 关闭（文档 4.4） */
export async function testProxyConfig(
  cfg: ProxyConfig,
  upstream: UpstreamProxy,
  log?: Logger,
): Promise<ProxyTestResult> {
  const started = Date.now();
  const forwarder = new LocalProxyForwarder(upstream, { log });
  try {
    const port = await forwarder.listen();
    const exit = await probeExitViaProxy(port);
    return {
      at: Date.now(),
      ok: true,
      latencyMs: Date.now() - started,
      ip: exit.ip,
      country: exit.country,
      countryCode: exit.countryCode,
      region: exit.region,
      city: exit.city,
      timezone: exit.timezone,
    };
  } catch (err) {
    return { at: Date.now(), ok: false, latencyMs: Date.now() - started, error: (err as Error).message };
  } finally {
    forwarder.close();
  }
}
