import { createHash, randomInt, randomUUID } from 'node:crypto';

export function uuid(): string {
  return randomUUID();
}

export function now(): number {
  return Date.now();
}

/** 生成 32 位有符号正整数范围内的指纹种子，与内核期望的 32 位整数一致 */
export function randomSeed(): number {
  return randomInt(1, 2 ** 31 - 1);
}

export function sha256File(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

/** 稳定伪随机：同一 seed 必然得到同一序列，用于按种子派生指纹细节 */
export function seededRandom(seed: number, salt = ''): () => number {
  let state = (seed >>> 0) ^ hashString(salt);
  return () => {
    // xorshift32
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function clampInt(v: number, min: number, max: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** 生成 a-b 之间、且落在 step 整数倍上的值 */
export function stepInt(rng: () => number, min: number, max: number, step = 1): number {
  const slots = Math.floor((max - min) / step) + 1;
  return min + Math.floor(rng() * slots) * step;
}

const SECRET_KEYS = [
  'password',
  'passwd',
  'pwd',
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'token',
  'secret',
];

/**
 * 日志脱敏：把 `key=value` / `"key":"value"` / Basic 认证串中的敏感信息替换为 ***。
 * 需求 5：日志中不得出现代理密码与 Cookie。
 */
export function redact(text: string): string {
  let out = text;
  for (const key of SECRET_KEYS) {
    const re1 = new RegExp(`(${key}\\s*[=:]\\s*)([^\\s,;"'\\]]+)`, 'gi');
    out = out.replace(re1, (_m, p1) => `${p1}***`);
    const re2 = new RegExp(`("${key}"\\s*:\\s*")([^"]*)(")`, 'gi');
    out = out.replace(re2, (_m, p1, _p2, p3) => `${p1}***${p3}`);
  }
  out = out.replace(/(Basic\s+)([A-Za-z0-9+/=]{8,})/gi, (_m, p1) => `${p1}***`);
  return out;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
