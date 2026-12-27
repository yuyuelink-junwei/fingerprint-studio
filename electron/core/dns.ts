import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidDohTemplate } from './dns-templates';

/**
 * 每个环境的「自定义 DNS」落地。
 *
 * 内核（Chromium）没有 `--dns-server` 这类命令行开关；经实测（158 内核 + netlog）：
 *  - `--dns-over-https-mode/--dns-over-https-templates` 对 headless 不生效；
 *  - `Preferences` 里的 dns_over_https 也不生效；
 *  - 真正生效的是 **用户数据目录下的 `Local State`** 文件中的 `dns_over_https`：
 *      {"dns_over_https":{"mode":"secure","templates":"https://dns.alidns.com/dns-query"}}
 *    启动后 netlog 中 secure_dns_mode=2、doh_config.servers 含该模板，域名解析走 DoH。
 *
 * 因为 `Local State` 是内核启动时读取的全局偏好文件，必须在拉起内核之前写好；
 * 环境未开启自定义 DNS 时要把它恢复为系统默认（mode=off），否则上一个环境的 DoH 会残留。
 */

export interface DohSettings {
  mode: 'secure';
  templates: string;
}

const DNS_KEY = 'dns_over_https';

/** 读取 Local State（不存在或损坏时返回空对象） */
function readLocalState(userDataDir: string): Record<string, unknown> {
  const file = join(userDataDir, 'Local State');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* 损坏的文件按空处理，下面会整体重写 */
  }
  return {};
}

function writeLocalState(userDataDir: string, state: Record<string, unknown>): void {
  mkdirSync(userDataDir, { recursive: true });
  const file = join(userDataDir, 'Local State');
  const tmp = file + '.fp-tmp';
  writeFileSync(tmp, JSON.stringify(state), 'utf8');
  try {
    renameSync(tmp, file);
  } catch {
    // 某些情况下（如杀软占用）rename 失败：直接覆盖写入
    writeFileSync(file, JSON.stringify(state), 'utf8');
    rmSync(tmp, { force: true });
  }
}

/**
 * 在启动内核之前把该环境的 DoH 设置写入其 Local State。
 *  - mode === 'doh' 且模板合法：写入 {mode:'secure', templates}
 *  - 否则：写入 {mode:'off'}（显式关闭，清除上一次可能残留的配置）
 */
export function applyDnsToUserData(userDataDir: string, mode: string | undefined, template: string | undefined): void {
  const state = readLocalState(userDataDir);
  const current = (state[DNS_KEY] ?? {}) as Record<string, unknown>;
  let next: Record<string, unknown>;
  if (mode === 'doh' && isValidDohTemplate(template)) {
    next = { ...current, mode: 'secure', templates: template!.trim() };
  } else if (mode === 'doh') {
    // 选了自定义 DNS 但模板非法：不覆盖成错误配置，退回系统默认
    next = { ...current, mode: 'off' };
    delete next.templates;
  } else {
    next = { ...current, mode: 'off' };
    delete next.templates;
  }
  state[DNS_KEY] = next;
  writeLocalState(userDataDir, state);
}

/** 读取当前环境 Local State 里的 DoH 配置（供自测/诊断） */
export function readDohFromUserData(userDataDir: string): { mode?: string; templates?: string } {
  const state = readLocalState(userDataDir);
  const cur = state[DNS_KEY] as { mode?: string; templates?: string } | undefined;
  return cur && typeof cur === 'object' ? cur : {};
}

/** 从 Local State 里移除 DoH 配置（清理用） */
export function clearDohFromUserData(userDataDir: string): void {
  const state = readLocalState(userDataDir);
  if (DNS_KEY in state) {
    delete state[DNS_KEY];
    writeLocalState(userDataDir, state);
  }
}
