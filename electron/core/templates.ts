import type { Brand, OsPlatform } from './types';
import { hashString, pick, seededRandom, stepInt } from './util';

/**
 * 指纹组合模板。
 * 目标：随机出来的每一项都能在真实世界找到对应机器，避免“苹果系统 + 4 核 + Win10 版本号”这类
 * 一眼假的组合。所有权重都是经验值，可按实盘数据再调。
 */

export interface OsVersionTemplate {
  /** 传给 --fingerprint-platform-version 的值 */
  version: string;
  /** 该版本在现实中出现的权重 */
  weight: number;
  /** 该版本常见的 CPU 核心数候选 */
  cores: number[];
  /** 常见窗口尺寸候选（仅用于窗口大小，不是屏幕分辨率伪装） */
  windowSizes: Array<{ width: number; height: number }>;
  /** 该版本对应的默认时区池（语言/时区联动的兜底） */
  localePool: string[];
}

export interface OsTemplate {
  os: OsPlatform;
  /** 平台在整体池中的权重 */
  weight: number;
  versions: OsVersionTemplate[];
  /** 该平台可用的品牌（macOS 上不会出现 Edge/Opera 桌面版的主流组合） */
  brands: Brand[];
}

const WIN_SIZES = [
  { width: 1920, height: 969 },
  { width: 1366, height: 705 },
  { width: 1536, height: 801 },
  { width: 1600, height: 837 },
  { width: 2560, height: 1337 },
];

const MAC_SIZES = [
  { width: 1440, height: 823 },
  { width: 1512, height: 860 },
  { width: 1728, height: 1000 },
  { width: 1680, height: 962 },
  { width: 2560, height: 1415 },
];

const LINUX_SIZES = [
  { width: 1920, height: 969 },
  { width: 1600, height: 837 },
  { width: 1280, height: 673 },
  { width: 2560, height: 1337 },
];

export const OS_TEMPLATES: OsTemplate[] = [
  {
    os: 'windows',
    weight: 62,
    brands: ['Chrome', 'Edge', 'Opera', 'Vivaldi'],
    versions: [
      { version: '10.0.19045', weight: 20, cores: [4, 6, 8, 12, 16], windowSizes: WIN_SIZES, localePool: ['zh-CN', 'en-US', 'ru-RU', 'pt-BR'] },
      { version: '10.0.22631', weight: 26, cores: [8, 12, 16, 20, 24], windowSizes: WIN_SIZES, localePool: ['zh-CN', 'en-US', 'de-DE', 'ja-JP'] },
      { version: '10.0.26100', weight: 30, cores: [8, 12, 16, 20, 24, 32], windowSizes: WIN_SIZES, localePool: ['en-US', 'zh-CN', 'fr-FR', 'es-ES'] },
      { version: '10.0.22000', weight: 6, cores: [8, 12, 16, 20], windowSizes: WIN_SIZES, localePool: ['en-US', 'zh-CN', 'ko-KR'] },
      { version: '6.1.7601', weight: 2, cores: [2, 4, 6, 8], windowSizes: LINUX_SIZES, localePool: ['zh-CN', 'en-US', 'ru-RU'] },
    ],
  },
  {
    os: 'macos',
    weight: 26,
    brands: ['Chrome', 'Vivaldi', 'Edge'],
    versions: [
      { version: '14.6.1', weight: 10, cores: [8, 10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'zh-CN', 'ja-JP'] },
      { version: '14.7.2', weight: 12, cores: [8, 10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'de-DE', 'zh-CN'] },
      { version: '15.1.0', weight: 18, cores: [8, 10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'zh-CN', 'fr-FR'] },
      { version: '15.2.0', weight: 20, cores: [10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'en-GB', 'zh-CN'] },
      { version: '15.3.1', weight: 16, cores: [10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'zh-CN', 'es-ES'] },
      { version: '26.1.0', weight: 8, cores: [10, 12], windowSizes: MAC_SIZES, localePool: ['en-US', 'zh-CN'] },
    ],
  },
  {
    os: 'linux',
    weight: 12,
    brands: ['Chrome', 'Chromium'],
    versions: [
      { version: '6.8.0', weight: 20, cores: [4, 8, 16], windowSizes: LINUX_SIZES, localePool: ['en-US', 'de-DE', 'ru-RU'] },
      { version: '6.11.0', weight: 24, cores: [8, 16, 32], windowSizes: LINUX_SIZES, localePool: ['en-US', 'fr-FR'] },
      { version: '6.12.3', weight: 30, cores: [8, 16, 32], windowSizes: LINUX_SIZES, localePool: ['en-US', 'pt-BR'] },
      { version: '6.14.1', weight: 26, cores: [16, 32, 64], windowSizes: LINUX_SIZES, localePool: ['en-US', 'nl-NL'] },
    ],
  },
];

/** 区域模板：语言与时区联动，用于随机与代理出口匹配 */
export interface LocaleTemplate {
  country: string;
  countryCode: string;
  lang: string;
  acceptLang: string;
  timezones: string[];
  weight: number;
}

export const LOCALES: LocaleTemplate[] = [
  { country: '美国', countryCode: 'US', lang: 'en-US', acceptLang: 'en-US,en', timezones: ['America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Phoenix'], weight: 22 },
  { country: '中国', countryCode: 'CN', lang: 'zh-CN', acceptLang: 'zh-CN,zh', timezones: ['Asia/Shanghai', 'Asia/Chongqing'], weight: 14 },
  { country: '英国', countryCode: 'GB', lang: 'en-GB', acceptLang: 'en-GB,en', timezones: ['Europe/London'], weight: 8 },
  { country: '德国', countryCode: 'DE', lang: 'de-DE', acceptLang: 'de-DE,de,en-US,en', timezones: ['Europe/Berlin'], weight: 7 },
  { country: '日本', countryCode: 'JP', lang: 'ja-JP', acceptLang: 'ja-JP,ja,en-US,en', timezones: ['Asia/Tokyo'], weight: 7 },
  { country: '法国', countryCode: 'FR', lang: 'fr-FR', acceptLang: 'fr-FR,fr,en-US,en', timezones: ['Europe/Paris'], weight: 5 },
  { country: '加拿大', countryCode: 'CA', lang: 'en-CA', acceptLang: 'en-CA,en,fr-CA', timezones: ['America/Toronto', 'America/Vancouver'], weight: 5 },
  { country: '澳大利亚', countryCode: 'AU', lang: 'en-AU', acceptLang: 'en-AU,en', timezones: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane'], weight: 4 },
  { country: '巴西', countryCode: 'BR', lang: 'pt-BR', acceptLang: 'pt-BR,pt,en-US,en', timezones: ['America/Sao_Paulo'], weight: 4 },
  { country: '俄罗斯', countryCode: 'RU', lang: 'ru-RU', acceptLang: 'ru-RU,ru,en-US,en', timezones: ['Europe/Moscow', 'Asia/Novosibirsk'], weight: 4 },
  { country: '新加坡', countryCode: 'SG', lang: 'en-SG', acceptLang: 'en-SG,en,zh-CN,zh', timezones: ['Asia/Singapore'], weight: 3 },
  { country: '荷兰', countryCode: 'NL', lang: 'nl-NL', acceptLang: 'nl-NL,nl,en-US,en', timezones: ['Europe/Amsterdam'], weight: 3 },
  { country: '韩国', countryCode: 'KR', lang: 'ko-KR', acceptLang: 'ko-KR,ko,en-US,en', timezones: ['Asia/Seoul'], weight: 3 },
  { country: '西班牙', countryCode: 'ES', lang: 'es-ES', acceptLang: 'es-ES,es,en-US,en', timezones: ['Europe/Madrid'], weight: 2 },
  { country: '意大利', countryCode: 'IT', lang: 'it-IT', acceptLang: 'it-IT,it,en-US,en', timezones: ['Europe/Rome'], weight: 2 },
  { country: '印度', countryCode: 'IN', lang: 'en-IN', acceptLang: 'en-IN,en,hi-IN', timezones: ['Asia/Kolkata'], weight: 2 },
  { country: '印度尼西亚', countryCode: 'ID', lang: 'id-ID', acceptLang: 'id-ID,id,en-US,en', timezones: ['Asia/Jakarta'], weight: 2 },
  { country: '越南', countryCode: 'VN', lang: 'vi-VN', acceptLang: 'vi-VN,vi,en-US,en', timezones: ['Asia/Ho_Chi_Minh'], weight: 2 },
  { country: '泰国', countryCode: 'TH', lang: 'th-TH', acceptLang: 'th-TH,th,en-US,en', timezones: ['Asia/Bangkok'], weight: 2 },
  { country: '土耳其', countryCode: 'TR', lang: 'tr-TR', acceptLang: 'tr-TR,tr,en-US,en', timezones: ['Europe/Istanbul'], weight: 2 },
  { country: '墨西哥', countryCode: 'MX', lang: 'es-MX', acceptLang: 'es-MX,es,en-US,en', timezones: ['America/Mexico_City'], weight: 2 },
  { country: '阿根廷', countryCode: 'AR', lang: 'es-AR', acceptLang: 'es-AR,es,en-US,en', timezones: ['America/Argentina/Buenos_Aires'], weight: 1 },
  { country: '波兰', countryCode: 'PL', lang: 'pl-PL', acceptLang: 'pl-PL,pl,en-US,en', timezones: ['Europe/Warsaw'], weight: 1 },
  { country: '乌克兰', countryCode: 'UA', lang: 'uk-UA', acceptLang: 'uk-UA,uk,ru-RU,en-US', timezones: ['Europe/Kiev'], weight: 1 },
  { country: '阿联酋', countryCode: 'AE', lang: 'en-AE', acceptLang: 'en-AE,en,ar-AE', timezones: ['Asia/Dubai'], weight: 1 },
  { country: '沙特阿拉伯', countryCode: 'SA', lang: 'ar-SA', acceptLang: 'ar-SA,ar,en-US,en', timezones: ['Asia/Riyadh'], weight: 1 },
  { country: '南非', countryCode: 'ZA', lang: 'en-ZA', acceptLang: 'en-ZA,en', timezones: ['Africa/Johannesburg'], weight: 1 },
  { country: '菲律宾', countryCode: 'PH', lang: 'en-PH', acceptLang: 'en-PH,en,fil-PH', timezones: ['Asia/Manila'], weight: 1 },
  { country: '马来西亚', countryCode: 'MY', lang: 'en-MY', acceptLang: 'en-MY,en,ms-MY', timezones: ['Asia/Kuala_Lumpur'], weight: 1 },
  { country: '香港', countryCode: 'HK', lang: 'zh-HK', acceptLang: 'zh-HK,zh-TW,zh,en-US,en', timezones: ['Asia/Hong_Kong'], weight: 2 },
  { country: '台湾', countryCode: 'TW', lang: 'zh-TW', acceptLang: 'zh-TW,zh,en-US,en', timezones: ['Asia/Taipei'], weight: 2 },
];

export const ALL_TIMEZONES: string[] = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Asia/Manila',
  'Asia/Kuala_Lumpur',
  'Asia/Ho_Chi_Minh',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Amsterdam',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Warsaw',
  'Europe/Kiev',
  'Europe/Moscow',
  'Europe/Istanbul',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
  'America/Toronto',
  'America/Vancouver',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Africa/Johannesburg',
  'Pacific/Auckland',
];

export const ALL_LANGS: string[] = [
  'zh-CN', 'zh-TW', 'zh-HK', 'en-US', 'en-GB', 'en-CA', 'en-AU', 'en-IN', 'ja-JP', 'ko-KR',
  'de-DE', 'fr-FR', 'es-ES', 'es-MX', 'pt-BR', 'pt-PT', 'ru-RU', 'it-IT', 'nl-NL', 'pl-PL',
  'tr-TR', 'vi-VN', 'th-TH', 'id-ID', 'uk-UA', 'ar-SA', 'he-IL', 'sv-SE', 'fi-FI', 'cs-CZ',
];

/** 语言 → 时区/国家 的兜底映射（用户只改语言时用来自动补时区） */
export function localeForLang(lang: string): LocaleTemplate | undefined {
  return LOCALES.find((l) => l.lang.toLowerCase() === lang.toLowerCase());
}

export function localeForCountryCode(code: string): LocaleTemplate | undefined {
  return LOCALES.find((l) => l.countryCode.toUpperCase() === code.toUpperCase());
}

export function localeForTimezone(tz: string): LocaleTemplate | undefined {
  return LOCALES.find((l) => l.timezones.includes(tz));
}

/** 按权重随机挑选 */
export function weightedPick<T extends { weight: number }>(rng: () => number, items: readonly T[]): T {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = rng() * total;
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

export function osTemplate(os: OsPlatform): OsTemplate {
  return OS_TEMPLATES.find((t) => t.os === os) ?? OS_TEMPLATES[0];
}

/**
 * 生成与内核大版本匹配的品牌版本号。
 * Chrome 直接用内核版本（浏览器本身就是这个版本）；
 * Edge / Opera / Vivaldi 使用各自的补丁号区间，但主版本必须与内核一致，否则 UA 与 Client Hints 会自相矛盾。
 */
export function brandVersionFor(brand: Brand, kernelVersion: string, rng: () => number): string {
  const parts = kernelVersion.split('.').map((n) => parseInt(n, 10)).filter((n) => Number.isFinite(n));
  const major = parts[0] ?? 150;
  const patchBase = parts[2] ?? 7871;
  if (brand === 'Chrome' || brand === 'Chromium') {
    return kernelVersion;
  }
  const ranges: Record<Exclude<Brand, 'Chrome' | 'Chromium'>, [number, number]> = {
    Edge: [3000, 3900],
    Opera: [5000, 5900],
    Vivaldi: [7000, 7900],
  };
  const range = ranges[brand as Exclude<Brand, 'Chrome' | 'Chromium'>];
  if (!range) return kernelVersion;
  const build = stepInt(rng, range[0], range[1], 1);
  const patch = stepInt(rng, 40, 260, 2);
  return `${major}.0.${build}.${patch}`;
}

/** 品牌版本与内核大版本是否匹配（用于矛盾检测） */
export function brandVersionMajor(v: string): number {
  const m = parseInt(v.split('.')[0] ?? '', 10);
  return Number.isFinite(m) ? m : -1;
}

/** 版本号字符串里的主版本, 例如 10.0.19045 => 10 */
export function osVersionMajor(os: OsPlatform, v: string): string {
  if (os === 'windows') return v.split('.')[1] ?? v;
  return v.split('.')[0] ?? v;
}

/** 供 UI 展示的“指纹摘要”散列，便于肉眼比对两次启动是否一致 */
export function fingerprintDigest(parts: unknown): string {
  const s = JSON.stringify(parts);
  return 'fp-' + (hashString(s) >>> 0).toString(16).padStart(8, '0').slice(0, 8);
}

export function createRng(seed: number, salt: string): () => number {
  return seededRandom(seed, salt);
}

export function randomWindowSize(rng: () => number, os: OsPlatform, versions: OsVersionTemplate[]): { width: number; height: number } {
  const tpl = versions[Math.floor(rng() * versions.length) % versions.length];
  return { ...pick(rng, tpl.windowSizes) };
}
