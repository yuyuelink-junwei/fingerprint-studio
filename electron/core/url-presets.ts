/**
 * 预定义 / 自定义启动 URL 的纯函数与预设表，不含 Node 依赖，主进程与渲染层都可引用。
 *
 * 设计目的：新建/编辑环境时可以点选多个常用站点（KernoQ 博客、购物、影视、音乐、AI 平台等），
 * 也可以手动添加任意地址；启动内核时按顺序作为多个标签页打开。
 */

export type UrlPresetGroup = '常用' | '购物' | '影视' | '音乐' | 'AI' | '工具';

export interface UrlPreset {
  id: string;
  label: string;
  url: string;
  group: UrlPresetGroup;
}

export const URL_PRESET_GROUPS: UrlPresetGroup[] = ['常用', '购物', '影视', '音乐', 'AI', '工具'];

/** 默认启动页：未配置启动 URL 时打开这个地址 */
export const DEFAULT_START_URL = 'https://ippure.com';

export const URL_PRESETS: UrlPreset[] = [
  // ---- 常用 ----
  { id: 'kernoq-blog', label: 'KernoQ 博客', url: 'https://blog.kernoq.top', group: '常用' },
  { id: 'google-account', label: 'Google 账号', url: 'https://accounts.google.com', group: '常用' },
  { id: 'chrome-webstore', label: 'Chrome 应用商店', url: 'https://chromewebstore.google.com', group: '常用' },
  { id: 'gmail', label: 'Gmail', url: 'https://mail.google.com', group: '常用' },
  { id: 'cloudflare', label: 'Cloudflare', url: 'https://dash.cloudflare.com', group: '常用' },
  { id: 'muse', label: 'Muse', url: 'https://muse.ai', group: '常用' },

  // ---- 购物 ----
  { id: 'taobao', label: '淘宝', url: 'https://www.taobao.com', group: '购物' },
  { id: 'tmall', label: '天猫', url: 'https://www.tmall.com', group: '购物' },
  { id: 'jd', label: '京东', url: 'https://www.jd.com', group: '购物' },
  { id: 'pinduoduo', label: '拼多多', url: 'https://www.pinduoduo.com', group: '购物' },
  { id: 'alibaba', label: '1688', url: 'https://www.1688.com', group: '购物' },
  { id: 'aliexpress', label: 'AliExpress', url: 'https://www.aliexpress.com', group: '购物' },
  { id: 'amazon', label: 'Amazon', url: 'https://www.amazon.com', group: '购物' },
  { id: 'ebay', label: 'eBay', url: 'https://www.ebay.com', group: '购物' },
  { id: 'shopee', label: 'Shopee', url: 'https://shopee.com', group: '购物' },
  { id: 'temu', label: 'Temu', url: 'https://www.temu.com', group: '购物' },
  { id: 'lazada', label: 'Lazada', url: 'https://www.lazada.com', group: '购物' },

  // ---- 影视 ----
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com', group: '影视' },
  { id: 'netflix', label: 'Netflix', url: 'https://www.netflix.com', group: '影视' },
  { id: 'bilibili', label: '哔哩哔哩', url: 'https://www.bilibili.com', group: '影视' },
  { id: 'iqiyi', label: '爱奇艺', url: 'https://www.iqiyi.com', group: '影视' },
  { id: 'qqvideo', label: '腾讯视频', url: 'https://v.qq.com', group: '影视' },
  { id: 'youku', label: '优酷', url: 'https://www.youku.com', group: '影视' },
  { id: 'mgtv', label: '芒果 TV', url: 'https://www.mgtv.com', group: '影视' },
  { id: 'disney', label: 'Disney+', url: 'https://www.disneyplus.com', group: '影视' },

  // ---- 音乐 ----
  { id: 'spotify', label: 'Spotify', url: 'https://open.spotify.com', group: '音乐' },
  { id: 'netease-music', label: '网易云音乐', url: 'https://music.163.com', group: '音乐' },
  { id: 'qqmusic', label: 'QQ 音乐', url: 'https://y.qq.com', group: '音乐' },
  { id: 'apple-music', label: 'Apple Music', url: 'https://music.apple.com', group: '音乐' },
  { id: 'yt-music', label: 'YouTube Music', url: 'https://music.youtube.com', group: '音乐' },
  { id: 'soundcloud', label: 'SoundCloud', url: 'https://soundcloud.com', group: '音乐' },

  // ---- AI ----
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com', group: 'AI' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai', group: 'AI' },
  { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com', group: 'AI' },
  { id: 'grok', label: 'Grok', url: 'https://grok.com', group: 'AI' },
  { id: 'perplexity', label: 'Perplexity', url: 'https://www.perplexity.ai', group: 'AI' },

  // ---- 工具 ----
  { id: 'google', label: 'Google', url: 'https://www.google.com', group: '工具' },
  { id: 'ippure', label: 'IPPure 纯净度', url: DEFAULT_START_URL, group: '工具' },
  { id: 'extensions', label: '扩展管理页', url: 'chrome://extensions', group: '工具' },
  { id: 'bing', label: 'Bing', url: 'https://www.bing.com', group: '工具' },
  { id: 'baidu', label: '百度', url: 'https://www.baidu.com', group: '工具' },
  { id: 'github', label: 'GitHub', url: 'https://github.com', group: '工具' },
  { id: 'x', label: 'X（Twitter）', url: 'https://x.com', group: '工具' },
  { id: 'weibo', label: '微博', url: 'https://weibo.com', group: '工具' },
  { id: 'zhihu', label: '知乎', url: 'https://www.zhihu.com', group: '工具' },
];

/** 单个环境的启动 URL 上限（避免命令行过长） */
export const MAX_START_URLS = 12;

/**
 * 规整用户输入的地址：
 *  - 去空白；空串返回空串；
 *  - `about:blank` 原样保留；
 *  - 没有协议时补 `https://`；
 *  - 其它非法输入返回空串。
 */
export function normalizeUrl(raw: string | undefined | null): string {
  const t = (raw ?? '').trim();
  if (!t) return '';
  if (t === 'about:blank') return t;
  // 内核内置页面（chrome://extensions 等）原样返回
  if (/^chrome:\/\//i.test(t)) return t;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  if (!/^(https?|about|chrome):/i.test(withScheme)) return '';
  try {
    const u = new URL(withScheme === 'about:blank' ? 'about:blank' : withScheme);
    return u.toString() === 'about:blank/' ? 'about:blank' : u.toString();
  } catch {
    return '';
  }
}

/** 是否为可启动的 URL（about:blank 也算合法） */
export function isValidStartUrl(raw: string | undefined | null): boolean {
  const t = (raw ?? '').trim();
  if (!t) return false;
  if (t === 'about:blank') return true;
  // 允许打开内核内置页面（如 chrome://extensions、chrome://settings）
  if (/^chrome:\/\/[a-z0-9._/-]+$/i.test(t)) return true;
  return /^https?:\/\/[^\s]+$/i.test(t) && normalizeUrl(t) !== '';
}

/** 去重、去空、保序，最多 MAX_START_URLS 条 */
export function dedupeUrls(list: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  for (const item of list) {
    const t = (item ?? '').trim();
    if (!t) continue;
    if (!out.includes(t)) out.push(t);
    if (out.length >= MAX_START_URLS) break;
  }
  return out;
}
