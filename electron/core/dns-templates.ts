/**
 * 自定义 DNS（DNS-over-HTTPS）相关的纯函数与预设，不含任何 Node 依赖，
 * 主进程与渲染层都可引用。
 */

export interface DohPreset {
  id: string;
  label: string;
  template: string;
}

/** 常用公共 DoH 解析器。国内网络优先阿里 / 腾讯。 */
export const DOH_PRESETS: DohPreset[] = [
  { id: 'alidns', label: '阿里公共 DNS（AliDNS）', template: 'https://dns.alidns.com/dns-query' },
  { id: 'dnspod', label: '腾讯 DNSPod（doh.pub）', template: 'https://doh.pub/dns-query' },
  { id: 'google', label: 'Google Public DNS', template: 'https://dns.google/dns-query' },
  { id: 'cloudflare', label: 'Cloudflare 1.1.1.1', template: 'https://cloudflare-dns.com/dns-query' },
  { id: '360', label: '360 安全 DNS', template: 'https://doh.360.cn/dns-query' },
  { id: 'opendns', label: 'OpenDNS（Cisco）', template: 'https://doh.opendns.com/dns-query' },
  { id: 'adguard-cn', label: 'AdGuard DNS（亚洲）', template: 'https://dns.adguard-dns.com/dns-query' },
];

/**
 * 检测到系统 DNS 被 fake-ip / 透明代理接管时自动启用的 DoH。
 * 选国内可直连的 AliDNS，避免 DoH 服务器本身也解析不到。
 */
export const DEFAULT_DOH_TEMPLATE = 'https://dns.alidns.com/dns-query';

/** 校验 DoH 模板地址：必须是 https:// 开头的绝对 URL，且不含空白字符 */
export function isValidDohTemplate(value: string | undefined | null): boolean {
  const t = (value ?? '').trim();
  if (!t || !/^https:\/\/[^\s]+$/i.test(t)) return false;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' && Boolean(u.hostname) && !/\s/.test(t);
  } catch {
    return false;
  }
}

/** 根据模板地址匹配预设名（用于界面回显），找不到返回 null */
export function presetForTemplate(value: string | undefined | null): DohPreset | null {
  const t = (value ?? '').trim().toLowerCase();
  if (!t) return null;
  return DOH_PRESETS.find((p) => p.template.toLowerCase() === t) ?? null;
}
