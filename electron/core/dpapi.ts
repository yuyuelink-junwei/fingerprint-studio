import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * 代理密码加密（文档 5）：优先 Windows DPAPI（当前用户作用域），
 * 非 Windows 或 DPAPI 不可用时降级为 AES-256-GCM + 机器标识派生密钥。
 * 两种方式产出的密文都带前缀，读取时按前缀选择解密路径。
 */

const PREFIX_DPAPI = 'dpapi:';
const PREFIX_AES = 'aesgcm:';

export type CryptoBackend = 'dpapi' | 'aesgcm' | 'none';

let cachedBackend: CryptoBackend | undefined;

export function cryptoBackend(): CryptoBackend {
  return cachedBackend ?? (process.platform === 'win32' ? 'dpapi' : 'aesgcm');
}

function isWindows(): boolean {
  return process.platform === 'win32';
}

const PS_PROTECT = [
  '$ErrorActionPreference="Stop"',
  'Add-Type -AssemblyName System.Security',
  '$raw = [Text.Encoding]::UTF8.GetBytes([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:FP_DATA)))',
  '$enc = [Security.Cryptography.ProtectedData]::Protect($raw, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([Convert]::ToBase64String($enc))',
].join('; ');

const PS_UNPROTECT = [
  '$ErrorActionPreference="Stop"',
  'Add-Type -AssemblyName System.Security',
  '$enc = [Convert]::FromBase64String($env:FP_DATA)',
  '$raw = [Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Text.Encoding]::UTF8.GetString($raw))))',
].join('; ');

async function runPowerShell(script: string, data: string): Promise<string> {
  const exe = isWindows() ? 'powershell.exe' : 'pwsh';
  const { stdout } = await execFileAsync(
    exe,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    {
      env: { ...process.env, FP_DATA: data },
      timeout: 20000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  const out = stdout.trim();
  if (!out) throw new Error('DPAPI 返回空结果');
  return out;
}

function machineKey(): Buffer {
  // 机器标识 + 用户名派生，避免明文密钥落地
  const seed = [
    process.env.COMPUTERNAME ?? '',
    process.env.USERNAME ?? '',
    process.env.USERDOMAIN ?? '',
    'fingerprint-studio/1',
  ].join('|');
  return createHash('sha256').update(seed).digest();
}

function aesEncrypt(plain: string): string {
  const key = machineKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX_AES + Buffer.concat([iv, tag, enc]).toString('base64');
}

function aesDecrypt(blob: string): string {
  const body = Buffer.from(blob.slice(PREFIX_AES.length), 'base64');
  const iv = body.subarray(0, 12);
  const tag = body.subarray(12, 28);
  const enc = body.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', machineKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

export async function protectSecret(plain: string): Promise<string> {
  if (!plain) return '';
  if (cachedBackend === 'aesgcm') return aesEncrypt(plain);
  if (isWindows()) {
    try {
      const b64 = Buffer.from(plain, 'utf8').toString('base64');
      const cipher = await runPowerShell(PS_PROTECT, b64);
      cachedBackend = 'dpapi';
      return PREFIX_DPAPI + cipher;
    } catch {
      cachedBackend = 'aesgcm';
      return aesEncrypt(plain);
    }
  }
  cachedBackend = 'aesgcm';
  return aesEncrypt(plain);
}

export async function unprotectSecret(blob: string): Promise<string> {
  if (!blob) return '';
  if (blob.startsWith(PREFIX_AES)) {
    try {
      return aesDecrypt(blob);
    } catch {
      return '';
    }
  }
  if (blob.startsWith(PREFIX_DPAPI)) {
    if (!isWindows()) return '';
    try {
      const body = blob.slice(PREFIX_DPAPI.length);
      const plainB64 = await runPowerShell(PS_UNPROTECT, body);
      cachedBackend = 'dpapi';
      return Buffer.from(plainB64, 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  // 兼容早期版本可能写入的裸 base64
  return '';
}

/** 供 UI 展示“密码已保存”而不回显明文 */
export function isSecretStored(blob: string | undefined | null): boolean {
  return Boolean(blob && blob.length > 0);
}
