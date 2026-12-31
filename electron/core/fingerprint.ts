import type { Brand, KernelRelease, OsPlatform, Profile, ProfileField, SpoofingSwitches } from './types';
import { LOCKABLE_FIELDS, SPOOFING_KEYS } from './types';
import { brandVersionFor, brandVersionMajor, localeForLang, localeForTimezone, osTemplate, OS_TEMPLATES, weightedPick, createRng, type LocaleTemplate } from './templates';
import { clampInt, pick, randomSeed, stepInt, uuid } from './util';
import { DEFAULT_DOH_TEMPLATE, isValidDohTemplate } from './dns-templates';
import { DEFAULT_START_URL, dedupeUrls, isValidStartUrl, MAX_START_URLS } from './url-presets';

export type IssueLevel = 'error' | 'warn';

export interface Issue {
  level: IssueLevel;
  field: string;
  message: string;
}

export interface RandomizeOptions {
  kernel: KernelRelease;
  /** 指定种子；不指定则随机 */
  seed?: number;
  /** 代理出口匹配出来的区域，用于自动时区/语言 */
  localeHint?: LocaleTemplate;
  /** 强制重新随机的字段；为空表示全部可动（锁定字段除外） */
  fields?: ProfileField[];
  /** 是否按代理出口匹配时区语言 */
  geoMatch?: boolean;
  now?: number;
}

const DEFAULT_SPOOFING: SpoofingSwitches = {
  font: true,
  audio: true,
  canvas: true,
  clientrects: true,
  gpu: true,
};

/**
 * 启发式引擎版本检测探针当前能识别的最高 Chrome 主版本。
 *
 * 检测站用 JS 特性探针推断“引擎版本”，探针表目前只覆盖到 151（实测 engine_version=151、
 * engine_version_max=151）。内核是 158 时，UA 若声明 158 会被判定
 * “UA 版本 ↔ 启发式检测版本差 ≥ 2 个大版本”（实测 major_diff=7，致命项）。
 * 因此默认把 UA / Client Hints 声明的版本对齐到该上限，内核特性仍是真实大版本。
 */
export const UA_VERSION_CEILING = 151;

/** 该内核默认对外声明的浏览器版本（Chrome 主版本限制在 UA_VERSION_CEILING 之内） */
export function declaredBrandVersion(brand: Brand, kernel: KernelRelease, rng: () => number): string {
  const capped = kernel.major > UA_VERSION_CEILING;
  const base = capped ? `${UA_VERSION_CEILING}.0.0.0` : kernel.version;
  if (brand === 'Chrome' || brand === 'Chromium') return base;
  return brandVersionFor(brand, base, rng);
}

/** 升级迁移：把旧数据里“跟随内核”的品牌版本重写为默认声明版本；无需迁移时返回 null */
export function realignBrandVersion(p: Profile, kernel: KernelRelease): string | null {
  if (kernel.major <= UA_VERSION_CEILING) return null;
  if (brandVersionMajor(p.brandVersion) !== kernel.major) return null;
  return declaredBrandVersion(p.brand, kernel, createRng(p.seed, 'bv|' + p.brand));
}

const UA_PLATFORM_TOKENS: Record<OsPlatform, string> = {
  windows: 'Windows NT 10.0; Win64; x64',
  macos: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64',
};

/**
 * 内核生成 UA 字符串时 `Chrome/<版本>` 令牌固定取内核主版本，`--fingerprint-brand-version`
 * 只影响 Client Hints（UA-CH）。把 UA 版本降到大版本以对齐启发式检测探针时，必须显式用
 * `--user-agent` 覆盖整条 UA，否则会变成 “UA 158 / Client Hints 151” 自相矛盾。
 */
export function buildUserAgentOverride(p: Profile, kernel: KernelRelease): string | null {
  const major = brandVersionMajor(p.brandVersion);
  if (!p.brandVersion || !major || major >= kernel.major) return null;
  const platform = UA_PLATFORM_TOKENS[p.os] ?? UA_PLATFORM_TOKENS.windows;
  const ua = `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  if (p.brand === 'Edge') return `${ua} Edg/${p.brandVersion}`;
  if (p.brand === 'Opera') return `${ua} OPR/${p.brandVersion}`;
  if (p.brand === 'Vivaldi') return `${ua} Vivaldi/${p.brandVersion}`;
  return ua;
}

function isLocked(p: Partial<Profile>, f: ProfileField): boolean {
  return Boolean(p.locks?.[f]);
}

function shouldReroll(p: Partial<Profile>, f: ProfileField, fields?: ProfileField[]): boolean {
  if (isLocked(p, f)) return false;
  if (!fields || fields.length === 0) return true;
  return fields.includes(f);
}

/** 新建环境用的空壳（未填指纹，调用 randomizeProfile 后完整） */
export function emptyProfile(name: string): Profile {
  const t = Date.now();
  return {
    id: uuid(),
    name,
    group: '',
    note: '',
    createdAt: t,
    updatedAt: t,
    seed: 0,
    os: 'windows',
    osVersion: '',
    brand: 'Chrome',
    brandVersion: '',
    hardwareConcurrency: 0,
    lang: '',
    acceptLang: '',
    timezone: '',
    proxyId: null,
    webrtcMode: 'proxy-only',
    geoMatch: false,
    dnsMode: 'auto',
    dnsTemplate: '',
    spoofing: { ...DEFAULT_SPOOFING },
    locks: {},
    windowSize: { width: 1600, height: 837 },
    startUrls: [DEFAULT_START_URL],
    startUrl: DEFAULT_START_URL,
    extraArgs: '',
    lastLaunchedAt: null,
  };
}

/**
 * 该环境启动时要打开的 URL 列表（有序）。
 * 兼容只有 startUrl 的旧数据；列表为空时回退到默认启动页 https://ippure.com。
 */
export function resolveStartUrls(p: Pick<Profile, 'startUrl' | 'startUrls'>): string[] {
  const list = dedupeUrls(Array.isArray(p.startUrls) && p.startUrls.length ? p.startUrls : [p.startUrl]);
  return list.length ? list : [DEFAULT_START_URL];
}

/**
 * 按种子派生一套互相匹配的指纹。
 * 规则来源：文档 4.3 —— 默认随机、可锁定、单项重随、生成后固定保存。
 */
export function randomizeProfile(input: Profile, opts: RandomizeOptions): { profile: Profile; issues: Issue[] } {
  const now = opts.now ?? Date.now();
  const p: Profile = { ...input, spoofing: { ...DEFAULT_SPOOFING, ...(input.spoofing ?? {}) }, locks: { ...(input.locks ?? {}) } };

  // 1) 种子
  if (shouldReroll(input, 'seed', opts.fields)) {
    p.seed = opts.seed ?? randomSeed();
  } else if (!Number.isFinite(p.seed) || p.seed <= 0) {
    p.seed = randomSeed();
  }

  // 2) 操作系统
  const rngOs = createRng(p.seed, 'os');
  if (shouldReroll(input, 'os', opts.fields)) {
    p.os = weightedPick(rngOs, OS_TEMPLATES).os;
  }
  if (!['windows', 'linux', 'macos'].includes(p.os)) p.os = 'windows';

  const tpl = osTemplate(p.os);

  // 3) 系统版本（跟随操作系统）
  const lockedVersion = isLocked(input, 'osVersion') && input.osVersion ? findOsVersion(p.os, input.osVersion) : undefined;
  if (shouldReroll(input, 'osVersion', opts.fields) || !findOsVersion(p.os, p.osVersion)) {
    const chosen = lockedVersion ?? weightedPick(createRng(p.seed, 'osver|' + p.os), tpl.versions);
    p.osVersion = chosen.version;
  }
  const verTpl = findOsVersion(p.os, p.osVersion) ?? weightedPick(createRng(p.seed, 'osver|' + p.os), tpl.versions);
  if (!findOsVersion(p.os, p.osVersion)) p.osVersion = verTpl.version;

  // 4) 品牌
  if (shouldReroll(input, 'brand', opts.fields)) {
    const allowed = tpl.brands.includes('Chrome') || tpl.brands.length === 0 ? tpl.brands : [...tpl.brands, 'Chrome' as Brand];
    // 内核大版本高于启发式检测探针上限时，只有 Chrome 品牌能把 UA 字符串与 UA-CH 里的
    // Google Chrome / Chromium 版本一起降到大版本（Edge/Opera/Vivaldi 的 UA-CH 中
    // Chromium 版本仍跟随内核），因此默认只用 Chrome 品牌，避免 UA-CH 自相矛盾。
    const brands = opts.kernel.major > UA_VERSION_CEILING ? ['Chrome' as Brand] : allowed;
    p.brand = pick(createRng(p.seed, 'brand|' + p.os), brands.length ? brands : ['Chrome']);
  }
  if (!tpl.brands.includes(p.brand)) {
    // 锁定的品牌在该系统上不常见，仍保留用户选择，但在 issues 里提示
  }

  // 5) 品牌版本：默认跟随内核；内核高于启发式检测探针上限时，UA 声明的版本对齐到上限
  //    （高于内核大版本的版本号无意义，会强制重算）
  if (
    shouldReroll(input, 'brandVersion', opts.fields) ||
    !p.brandVersion ||
    brandVersionMajor(p.brandVersion) > opts.kernel.major
  ) {
    if (!(isLocked(input, 'brandVersion') && input.brandVersion && brandVersionMajor(input.brandVersion) <= opts.kernel.major)) {
      p.brandVersion = declaredBrandVersion(p.brand, opts.kernel, createRng(p.seed, 'bv|' + p.brand));
    }
  }

  // 6) CPU 核心数：必须落在该版本的可信区间内
  if (shouldReroll(input, 'hardwareConcurrency', opts.fields) || !p.hardwareConcurrency) {
    const cores = verTpl.cores;
    p.hardwareConcurrency = cores[Math.floor(createRng(p.seed, 'cores|' + p.osVersion)() * cores.length) % cores.length];
  }

  // 7) 窗口尺寸（注意：这是窗口大小，不是屏幕分辨率伪装）
  if (shouldReroll(input, 'windowSize', opts.fields) || !p.windowSize?.width) {
    const sizes = verTpl.windowSizes;
    p.windowSize = { ...pick(createRng(p.seed, 'win|' + p.osVersion), sizes) };
  }

  // 8) 语言 / 时区：按“区域”整体抽取，保证语言与时区互相匹配（文档 4.3）
  const hint = opts.localeHint;
  const useHint = Boolean(opts.geoMatch && hint);
  const poolLocales = verTpl.localePool
    .map((l) => localeForLang(l))
    .filter((x): x is LocaleTemplate => Boolean(x));
  const fallbackPool = poolLocales.length ? poolLocales : [localeForLang('en-US')!];
  const rngLocale = createRng(p.seed, 'locale');
  const wantTz = shouldReroll(input, 'timezone', opts.fields) || !p.timezone;
  const wantLang = shouldReroll(input, 'lang', opts.fields) || !p.lang;
  const tzLocked = isLocked(input, 'timezone') && Boolean(input.timezone);
  const langLocked = isLocked(input, 'lang') && Boolean(input.lang);

  const pickTzOf = (loc: LocaleTemplate): string => {
    const list = loc.timezones;
    return list[Math.floor(rngLocale() * list.length) % list.length];
  };
  const pickLocale = (): LocaleTemplate =>
    useHint ? hint! : fallbackPool[Math.floor(rngLocale() * fallbackPool.length) % fallbackPool.length];

  if (wantTz && wantLang && !tzLocked && !langLocked) {
    // 两者都自由：整抽一个区域，语言与时区天然一致
    const loc = pickLocale();
    p.lang = loc.lang;
    p.timezone = useHint ? loc.timezones[0] : pickTzOf(loc);
  } else if (wantTz) {
    if (!tzLocked) p.timezone = useHint ? hint!.timezones[0] : pickTzOf(pickLocale());
    if (!langLocked) {
      const loc = localeForTimezone(p.timezone) ?? fallbackPool[0];
      p.lang = loc.lang;
    }
  } else if (wantLang) {
    // 只换语言：时区跟着语言所在区域走，避免出现“英语 + 巴西时区”
    if (!langLocked) p.lang = useHint ? hint!.lang : pick(rngLocale, verTpl.localePool);
    if (!tzLocked) {
      const loc = localeForLang(p.lang) ?? localeForTimezone(p.timezone) ?? fallbackPool[0];
      p.timezone = useHint ? hint!.timezones[0] : pickTzOf(loc);
    }
  }

  // accept-lang 必须与最终语言一致，否则站点会判定语言自相矛盾
  const acceptLocked = isLocked(input, 'acceptLang') && Boolean(input.acceptLang);
  if (shouldReroll(input, 'acceptLang', opts.fields) || !p.acceptLang) {
    if (!acceptLocked) {
      const loc = localeForLang(p.lang) ?? localeForTimezone(p.timezone) ?? localeForLang('en-US')!;
      p.acceptLang = loc.acceptLang;
    }
  } else if (wantLang && !acceptLocked) {
    const loc = localeForLang(p.lang) ?? localeForTimezone(p.timezone) ?? localeForLang('en-US')!;
    p.acceptLang = loc.acceptLang;
  }

  p.updatedAt = now;
  const issues = validateProfile(p, opts.kernel);
  return { profile: p, issues };
}

export function findOsVersion(os: OsPlatform, version: string) {
  const tpl = osTemplate(os);
  return tpl.versions.find((v) => v.version === version);
}

/** 单个字段被用户手改后，做联动与校验 */
export function patchField(
  input: Profile,
  field: ProfileField,
  value: unknown,
  kernel: KernelRelease,
): { profile: Profile; issues: Issue[] } {
  const p: Profile = { ...input, locks: { ...(input.locks ?? {}) }, spoofing: { ...input.spoofing } };

  switch (field) {
    case 'seed': {
      const n = clampInt(Number(value), 1, 2147483647);
      p.seed = n;
      break;
    }
    case 'os':
      p.os = value as OsPlatform;
      // 换操作系统后，原系统版本与品牌可能都失效：重新派生
      p.locks = { ...p.locks };
      delete p.locks.osVersion;
      if (!findOsVersion(p.os, p.osVersion)) delete p.locks.osVersion;
      p.osVersion = '';
      break;
    case 'osVersion':
      p.osVersion = String(value);
      break;
    case 'brand':
      p.brand = value as Brand;
      if (!isLocked(p, 'brandVersion')) {
        p.brandVersion = declaredBrandVersion(p.brand, kernel, createRng(p.seed, 'bv|' + p.brand));
      }
      break;
    case 'brandVersion':
      p.brandVersion = String(value);
      break;
    case 'hardwareConcurrency':
      p.hardwareConcurrency = clampInt(Number(value), 1, 128);
      break;
    case 'lang': {
      p.lang = String(value);
      const loc = localeForLang(p.lang);
      if (loc && !isLocked(p, 'timezone')) p.timezone = loc.timezones[0];
      if (loc && !isLocked(p, 'acceptLang')) p.acceptLang = loc.acceptLang;
      break;
    }
    case 'acceptLang':
      p.acceptLang = String(value);
      break;
    case 'timezone':
      p.timezone = String(value);
      break;
    case 'windowSize': {
      const ws = value as { width: number; height: number };
      p.windowSize = {
        width: clampInt(ws.width, 800, 7680),
        height: clampInt(ws.height, 600, 4320),
      };
      break;
    }
    default:
      break;
  }

  // 换系统或版本后补齐缺失项
  if (field === 'os' || field === 'osVersion') {
    const tpl = osTemplate(p.os);
    if (!findOsVersion(p.os, p.osVersion)) {
      const chosen = weightedPick(createRng(p.seed, 'osver|' + p.os), tpl.versions);
      p.osVersion = chosen.version;
    }
    const verTpl = findOsVersion(p.os, p.osVersion)!;
    if (!verTpl.cores.includes(p.hardwareConcurrency) && !isLocked(p, 'hardwareConcurrency')) {
      p.hardwareConcurrency = verTpl.cores[Math.floor(createRng(p.seed, 'cores|fix')() * verTpl.cores.length) % verTpl.cores.length];
    }
    if (!tpl.brands.includes(p.brand) && !isLocked(p, 'brand')) p.brand = tpl.brands[0] ?? 'Chrome';
    if (!isLocked(p, 'brandVersion')) {
      p.brandVersion = declaredBrandVersion(p.brand, kernel, createRng(p.seed, 'bv|' + p.brand));
    }
  }

  p.updatedAt = Date.now();
  return { profile: p, issues: validateProfile(p, kernel) };
}

/** 指纹矛盾检测（文档 4.3 “配置出现矛盾时给出提示”） */
export function validateProfile(p: Profile, kernel: KernelRelease): Issue[] {
  const issues: Issue[] = [];
  const push = (level: IssueLevel, field: string, message: string) => issues.push({ level, field, message });

  if (!p.seed || p.seed <= 0 || p.seed > 2147483647) {
    push('error', 'seed', '指纹种子必须是 1 ~ 2147483647 之间的 32 位正整数');
  }
  if (!p.name?.trim()) push('warn', 'name', '环境名称为空，建议填写便于识别的名字');

  const tpl = osTemplate(p.os);
  const verTpl = findOsVersion(p.os, p.osVersion);
  if (!verTpl) {
    push('error', 'osVersion', `系统版本 ${p.osVersion || '(空)'} 不属于 ${p.os} 的可信版本列表`);
  }
  if (!tpl.brands.includes(p.brand)) {
    push('warn', 'brand', `${p.brand} 在 ${p.os} 上不是主流组合，容易被行为分析标记`);
  }
  const bvMajor = brandVersionMajor(p.brandVersion);
  // 内核比启发式检测探针新时，允许（并且默认）把 UA 声明的版本降到大版本上限
  const alignedToProbe = kernel.major > UA_VERSION_CEILING && bvMajor === UA_VERSION_CEILING;
  if (p.brandVersion) {
    if (bvMajor > kernel.major) {
      push('error', 'brandVersion', `品牌版本主版本 ${bvMajor} 高于内核大版本 ${kernel.major}，UA 不能声明比引擎更新的版本`);
    } else if (bvMajor !== kernel.major && !alignedToProbe) {
      const msg = `品牌版本 ${p.brandVersion} 与内核 ${kernel.version} 不同：UA / Client Hints 将按 ${bvMajor} 声明`;
      if (p.brand === 'Chrome' || p.brand === 'Chromium') push('warn', 'brandVersion', msg);
      else push('error', 'brandVersion', `${msg}，且非 Chrome 品牌的 UA-CH 中 Chromium 版本仍跟随内核，建议改用 Chrome 品牌`);
    } else if (alignedToProbe && p.brand !== 'Chrome' && p.brand !== 'Chromium') {
      push(
        'warn',
        'brandVersion',
        `内核 ${kernel.major} 高于启发式检测探针上限 ${UA_VERSION_CEILING}：${p.brand} 品牌在 UA-CH 里的 Chromium 版本仍是 ${kernel.major}，建议品牌改用 Chrome 以便完整对齐`,
      );
    }
  }

  if (verTpl && !verTpl.cores.includes(p.hardwareConcurrency)) {
    push('warn', 'hardwareConcurrency', `${p.hardwareConcurrency} 核在 ${p.osVersion} 上较少见，可信区间为 ${verTpl.cores.join('/')}`);
  }

  const tzLocale = localeForTimezone(p.timezone);
  if (tzLocale && tzLocale.lang !== p.lang) {
    push('warn', 'timezone', `时区 ${p.timezone} 通常对应 ${tzLocale.lang}，当前语言是 ${p.lang}`);
  }
  if (p.lang && p.acceptLang && !p.acceptLang.toLowerCase().startsWith(p.lang.toLowerCase())) {
    push('warn', 'acceptLang', 'accept-lang 首个语言与 --lang 不一致，部分站点会据此判定异常');
  }
  if (!p.acceptLang) push('warn', 'acceptLang', 'accept-lang 为空，将退化为内核默认值');

  const urls = resolveStartUrls(p);
  const badUrls = urls.filter((u) => !isValidStartUrl(u));
  if (badUrls.length) {
    push('error', 'startUrls', `启动 URL 不是合法地址：${badUrls.join('、')}（需 http(s):// 开头，或 about:blank）`);
  }
  if (Array.isArray(p.startUrls) && p.startUrls.length > MAX_START_URLS) {
    push('warn', 'startUrls', `启动 URL 超过 ${MAX_START_URLS} 个，超出的部分不会打开`);
  }

  if (p.os === 'windows' && p.osVersion === '6.1.7601' && kernel.major >= 110) {
    push('error', 'osVersion', `内核 ${kernel.major} 起已不支持 Windows 7，该组合无法启动或会暴露矛盾`);
  }

  const maxW = p.os === 'macos' ? 3456 : 3840;
  if (p.windowSize.width > maxW) {
    push('warn', 'windowSize', `窗口宽度 ${p.windowSize.width} 超出常见显示器范围（这是窗口尺寸，不是屏幕分辨率伪装）`);
  }

  const disabled = effectiveDisabledSpoofing(p);
  if (disabled.length === SPOOFING_KEYS.length) {
    push('warn', 'spoofing', '所有伪装项都被关闭，指纹基本不生效');
  }
  if ((disabled.length > 0 || SPOOFING_KEYS.some((k) => !p.spoofing[k])) && !kernel.supportsDisableSpoofing) {
    push('warn', 'spoofing', `内核 ${kernel.major} 不支持 --disable-spoofing，部分关闭项将退化为旧参数或无效`);
  }

  if (p.webrtcMode === 'proxy-only' && !p.proxyId) {
    push('warn', 'webrtcMode', '未配置代理时 --disable-non-proxied-udp 没有实际意义');
  }
  if (p.dnsMode === 'doh') {
    if (!isValidDohTemplate(p.dnsTemplate)) {
      push('error', 'dnsTemplate', '自定义 DNS 需要填写 https:// 开头的 DoH（DNS-over-HTTPS）地址，例如 https://dns.alidns.com/dns-query');
    } else if (p.proxyId) {
      push('warn', 'dnsTemplate', '已绑定代理时域名解析通常由代理端完成，自定义 DoH 只对未经代理的解析生效');
    }
  }
  if (kernel.deprecated) {
    push('warn', 'kernel', kernel.deprecated);
  }
  if (!p.proxyId) {
    push('warn', 'proxyId', '未绑定代理，环境将使用本机真实出口 IP');
  }

  return issues;
}

export interface ArgPreview {
  flag: string;
  value: string;
  note?: string;
}

export type SpoofingKey = (typeof SPOOFING_KEYS)[number];

/**
 * 实际需要传给内核的 `--disable-spoofing` 项。
 *
 * 内核在 `--fingerprint-platform=macos/linux` 时，字体伪装会把系统字体列表替换成
 * 对应平台的字体（PingFang / Noto 等），而 Windows 主机上这些字体并不存在，
 * 网页上的中文会全部渲染成方框（乱码）。因此在非 Windows 平台下强制关闭字体伪装，
 * 用真实系统字体渲染；Windows 平台不受影响，按用户配置照常伪装。
 */
export function effectiveDisabledSpoofing(p: Pick<Profile, 'os' | 'spoofing'>): SpoofingKey[] {
  const keys: SpoofingKey[] = [];
  for (const k of SPOOFING_KEYS) {
    const off = !p.spoofing[k];
    const forceFontOff = k === 'font' && p.os !== 'windows';
    if (off || forceFontOff) keys.push(k);
  }
  return keys;
}

/** 环境编辑页“参数预览” */
export function buildArgPreview(p: Profile, kernel: KernelRelease, proxyPort: number | null): ArgPreview[] {
  const out: ArgPreview[] = [];
  out.push({ flag: '--fingerprint', value: String(p.seed), note: '指纹种子，决定大部分随机项' });
  out.push({ flag: '--fingerprint-platform', value: p.os, note: '操作系统' });
  out.push({ flag: '--fingerprint-platform-version', value: p.osVersion, note: '系统版本' });
  out.push({ flag: '--fingerprint-brand', value: p.brand, note: 'UA 品牌' });
  out.push({
    flag: '--fingerprint-brand-version',
    value: p.brandVersion,
    note: brandVersionMajor(p.brandVersion) < kernel.major ? `UA / Client Hints 声明版本（对齐启发式检测上限 ${UA_VERSION_CEILING}，内核仍是 ${kernel.major}）` : 'UA / Client Hints 声明版本',
  });
  const uaOverride = buildUserAgentOverride(p, kernel);
  if (uaOverride) {
    out.push({ flag: '--user-agent', value: uaOverride, note: '内核 UA 字符串里的 Chrome 版本固定取内核大版本，这里显式覆盖以与 Client Hints 保持一致' });
  }
  out.push({ flag: '--fingerprint-hardware-concurrency', value: String(p.hardwareConcurrency), note: 'CPU 核心数' });
  out.push({ flag: '--lang', value: p.lang, note: '界面语言' });
  out.push({ flag: '--accept-lang', value: p.acceptLang, note: 'Accept-Language 头' });
  out.push({ flag: '--timezone', value: p.timezone, note: '时区' });
  if (p.proxyId) {
    out.push({
      flag: '--proxy-server',
      value: proxyPort ? `http://127.0.0.1:${proxyPort}` : 'http://127.0.0.1:<自动分配>',
      note: '指向启动器内置的本地转发端口（内核不支持账号密码，认证由转发层注入）',
    });
    if (p.webrtcMode === 'proxy-only') {
      out.push({ flag: '--disable-non-proxied-udp', value: '（布尔）', note: '禁止非代理 UDP，防止 WebRTC 泄漏真实 IP' });
    }
  }
  if (p.webrtcMode === 'disabled') {
    out.push({ flag: 'WebRTC 禁用', value: 'CDP 注入', note: '启动时经本地 DevTools 管道在页面脚本前注入：RTCPeerConnection 调用即抛 NotSupportedError' });
  }
  if (p.dnsMode === 'doh' && p.dnsTemplate?.trim()) {
    out.push({ flag: '安全 DNS (DoH)', value: p.dnsTemplate.trim(), note: '写入该环境 Local State 的 dns_over_https（mode=secure），由内核内置解析器使用' });
  } else if (p.dnsMode !== 'doh') {
    out.push({
      flag: '安全 DNS (DoH)',
      value: '自动',
      note: `系统 DNS；启动时检测到 fake-ip（VPN / 透明代理接管）会自动改用 ${DEFAULT_DOH_TEMPLATE}`,
    });
  }
  const disabled = effectiveDisabledSpoofing(p);
  if (disabled.length) {
    if (kernel.supportsDisableSpoofing) {
      out.push({ flag: '--disable-spoofing', value: disabled.join(','), note: '关闭指定的指纹伪装项（Chrome 144+）' });
    } else {
      if (disabled.includes('gpu')) out.push({ flag: '--disable-gpu-fingerprint', value: '（布尔）', note: `内核 ${kernel.major} 的旧参数` });
    }
  }
  out.push({ flag: '--window-size', value: `${p.windowSize.width},${p.windowSize.height}`, note: '窗口尺寸（不等于屏幕分辨率伪装）' });
  out.push({ flag: '扩展程序', value: '--load-extension=<在「设置 → 扩展程序」中配置>', note: '内置内核基于 ungoogled Chromium，Chrome 应用商店不能在线安装，需手动加载解压后的扩展目录' });
  const startUrls = resolveStartUrls(p);
  out.push({
    flag: '启动 URL',
    value: startUrls.join('  '),
    note: startUrls.length > 1 ? `共 ${startUrls.length} 个，按顺序作为多个标签页打开` : undefined,
  });
  return out;
}

/** 组装最终命令行（不含 exe 与 user-data-dir） */
export function buildChromiumArgs(
  p: Profile,
  kernel: KernelRelease,
  opts: { proxyPort?: number | null; userDataDir?: string; extensionDirs?: string[] } = {},
): string[] {
  const args: string[] = [];
  if (opts.userDataDir) args.push(`--user-data-dir=${opts.userDataDir}`);
  args.push(`--fingerprint=${p.seed}`);
  args.push(`--fingerprint-platform=${p.os}`);
  if (p.osVersion) args.push(`--fingerprint-platform-version=${p.osVersion}`);
  args.push(`--fingerprint-brand=${p.brand}`);
  if (p.brandVersion) args.push(`--fingerprint-brand-version=${p.brandVersion}`);
  // UA 版本降到大版本（对齐启发式检测探针）时，内核 UA 字符串里的 Chrome 令牌仍是内核版本，
  // 必须显式覆盖，否则会出现 “UA 158 / Client Hints 151” 自相矛盾。
  const uaOverride = buildUserAgentOverride(p, kernel);
  if (uaOverride) args.push(`--user-agent=${uaOverride}`);
  args.push(`--fingerprint-hardware-concurrency=${p.hardwareConcurrency}`);
  if (p.lang) args.push(`--lang=${p.lang}`);
  if (p.acceptLang) args.push(`--accept-lang=${p.acceptLang}`);
  if (p.timezone) args.push(`--timezone=${p.timezone}`);

  if (p.proxyId && opts.proxyPort) {
    // 内核不支持带账号密码的代理，统一指向本地转发端口
    args.push(`--proxy-server=http://127.0.0.1:${opts.proxyPort}`);
    if (p.webrtcMode === 'proxy-only') args.push('--disable-non-proxied-udp');
  }
  if (p.webrtcMode === 'disabled') {
    // 启动器通过 stdio 管道（fd 3/4）注入 WebRTC 禁用脚本，不开放本地调试端口
    args.push('--remote-debugging-pipe');
  }
  // 手动加载的扩展程序（解压后的扩展目录，含 manifest.json）。
  // ungoogled Chromium 不支持从 Chrome 应用商店在线安装，扩展只能以 --load-extension 方式加载。
  const extDirs = (opts.extensionDirs ?? []).map((d) => (d ?? '').trim()).filter(Boolean);
  if (extDirs.length) {
    args.push(`--load-extension=${extDirs.join(',')}`);
  }

  const disabled = effectiveDisabledSpoofing(p);
  if (disabled.length) {
    if (kernel.supportsDisableSpoofing) {
      args.push(`--disable-spoofing=${disabled.join(',')}`);
    } else if (disabled.includes('gpu')) {
      args.push('--disable-gpu-fingerprint');
    }
  }

  args.push(`--window-size=${p.windowSize.width},${p.windowSize.height}`);
  args.push('--no-first-run');
  args.push('--no-default-browser-check');

  const extra = p.extraArgs
    .split(/\r?\n|;/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const e of extra) args.push(e.startsWith('-') ? e : `--${e}`);

  // WebRTC 禁用模式先以 about:blank 启动，启动器注入脚本后再逐个导航到启动 URL，
  // 避免首屏页面的脚本先于注入执行；普通模式直接按顺序把多个 URL 作为多个标签页打开。
  if (p.webrtcMode === 'disabled') {
    args.push('about:blank');
  } else {
    for (const u of resolveStartUrls(p)) args.push(u);
  }
  return args;
}

/** 新建环境时的一键生成 */
export function createProfile(opts: {
  name: string;
  kernel: KernelRelease;
  localeHint?: LocaleTemplate;
  geoMatch: boolean;
}): { profile: Profile; issues: Issue[] } {
  const base = emptyProfile(opts.name);
  const { profile } = randomizeProfile(base, {
    kernel: opts.kernel,
    localeHint: opts.localeHint,
    geoMatch: opts.geoMatch,
  });
  return { profile, issues: validateProfile(profile, opts.kernel) };
}

export function sortedLockFields(locks: Record<string, boolean>): ProfileField[] {
  return LOCKABLE_FIELDS.filter((f) => locks[f]);
}

export { SPOOFING_KEYS, LOCKABLE_FIELDS };
