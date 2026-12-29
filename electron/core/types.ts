/**
 * 领域模型定义。core 目录下的代码不依赖 electron，可被独立测试。
 */

export type OsPlatform = 'windows' | 'linux' | 'macos';
export type Brand = 'Chrome' | 'Edge' | 'Opera' | 'Vivaldi' | 'Chromium';
export type ProxyProtocol = 'http' | 'https' | 'socks5';
/**
 * WebRTC 策略：
 *  - proxy-only：加 `--disable-non-proxied-udp`，只允许经代理的 UDP/TCP（默认）
 *  - default：内核默认
 *  - disabled：禁用 WebRTC。启动时经本地 CDP 调试通道在页面脚本执行前注入脚本，
 *    把 RTCPeerConnection / webkitRTCPeerConnection 换成调用即抛 NotSupportedError 的桩
 */
export type WebRtcMode = 'proxy-only' | 'default' | 'disabled';
/**
 * DNS 解析策略：
 *  - auto：系统 / 内核默认。启动时探测系统 DNS 是否被 fake-ip（VPN / 透明代理）接管，
 *    若接管则自动改用 DoH，避免检测站看到 resolver_count=0（“DNS 黑洞”）
 *  - doh：强制使用自定义 DoH 模板（写入该环境用户数据目录的 Local State）
 */
export type DnsMode = 'auto' | 'doh';

/** `--disable-spoofing` 对应的五个可关闭项（Chrome 144+） */
export interface SpoofingSwitches {
  font: boolean;
  audio: boolean;
  canvas: boolean;
  clientrects: boolean;
  gpu: boolean;
}

export const SPOOFING_KEYS = ['font', 'audio', 'canvas', 'clientrects', 'gpu'] as const;

/** 代理配置。密码只以 DPAPI 密文保存，永不落地明文。 */
export interface ProxyConfig {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
  /** DPAPI(当前用户) 加密后的 base64；空账号时为空串 */
  passwordEnc: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  lastTest?: ProxyTestResult;
}

export interface ProxyTestResult {
  at: number;
  ok: boolean;
  latencyMs?: number;
  ip?: string;
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  timezone?: string;
  error?: string;
}

/** 单个环境（浏览器实例配置）。指纹生成后固定保存。 */
export interface Profile {
  id: string;
  name: string;
  group: string;
  note: string;
  createdAt: number;
  updatedAt: number;

  // 指纹核心
  seed: number;
  os: OsPlatform;
  osVersion: string;
  brand: Brand;
  brandVersion: string;
  hardwareConcurrency: number;
  lang: string;
  acceptLang: string;
  timezone: string;

  // 网络
  proxyId: string | null;
  webrtcMode: WebRtcMode;
  geoMatch: boolean;
  dnsMode?: DnsMode;
  /** DoH 模板地址，例如 https://dns.alidns.com/dns-query */
  dnsTemplate?: string;

  // 伪装开关
  spoofing: SpoofingSwitches;

  // 字段锁定（锁定后重新随机不会改动该字段）
  locks: Record<string, boolean>;

  // 启动参数
  windowSize: { width: number; height: number };
  /** 启动时打开的 URL（有序，可多个）；空表示 about:blank */
  startUrls?: string[];
  /** 兼容字段：等于 startUrls[0]，旧数据与导入导出仍使用 */
  startUrl: string;
  extraArgs: string;

  lastLaunchedAt: number | null;
  /** 最后一次代理出口信息（启动时写入，仅作展示） */
  lastExit?: { ip?: string; country?: string; timezone?: string; at: number };
}

export type ProfileField =
  | 'seed'
  | 'osVersion'
  | 'brandVersion'
  | 'hardwareConcurrency'
  | 'lang'
  | 'acceptLang'
  | 'timezone'
  | 'windowSize'
  | 'os'
  | 'brand';

export const LOCKABLE_FIELDS: ProfileField[] = [
  'seed',
  'os',
  'osVersion',
  'brand',
  'brandVersion',
  'hardwareConcurrency',
  'lang',
  'acceptLang',
  'timezone',
  'windowSize',
];

/** 内核清单中的一条版本记录 */
export interface KernelRelease {
  version: string;
  major: number;
  url: string;
  fileName: string;
  sizeBytes?: number;
  sha256?: string;
  /** 该版本是否仍支持 GPU 厂商自定义参数（Chrome 144 起移除） */
  supportsGpuVendorArgs: boolean;
  /** 该版本是否支持 `--disable-spoofing` */
  supportsDisableSpoofing: boolean;
  /** 已知缺陷说明（有值时界面会提示不推荐使用） */
  deprecated?: string;
  notes?: string;
}

export interface KernelInstall {
  version: string;
  dir: string;
  exePath: string;
  installedAt: number;
  sha256: string;
  sizeBytes: number;
}

export interface AppSettings {
  id: 'app';
  kernelVersion: string;
  /** 自定义内核可执行文件路径（留空则使用受管内核） */
  customKernelPath: string;
  dataDir: string;
  /** 同时运行上限，0 表示不限制 */
  maxRunning: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  defaultStartUrl: string;
  /** 新建环境默认随机生成 */
  autoRandomOnCreate: boolean;
  /** 新建环境默认按代理出口匹配时区/语言 */
  autoGeoMatch: boolean;
  /** 关闭页面时最小化到托盘 */
  minimizeToTray: boolean;
  /**
   * 手动加载的扩展程序目录（解压后的扩展文件夹，含 manifest.json）。
   * 启动环境时以 `--load-extension=dir1,dir2` 传给内核。
   * 注意：内置内核基于 ungoogled Chromium，Chrome 应用商店不能在线安装，扩展只能手动加载。
   */
  extensionDirs: string[];
  updatedAt: number;
}

export interface RunningState {
  profileId: string;
  pid: number;
  startedAt: number;
  proxyPort: number;
  userDataDir: string;
  args: string[];
}

export interface ImportBundle {
  kind: 'fingerprint-studio/profiles';
  version: 1;
  exportedAt: number;
  profiles: Profile[];
  /** 导入时不包含密码，仅保留 host/port/username 与占位符 */
  proxies?: Array<Omit<ProxyConfig, 'passwordEnc'> & { passwordEnc?: string }>;
}
