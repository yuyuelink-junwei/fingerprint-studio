import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import type { DocStore } from './db';
import type { Logger } from './logger';
import type { AppPaths } from './paths';
import type { KernelInstall, KernelRelease } from './types';
import { fmtBytes } from './util';

const execFileAsync = promisify(execFile);

/**
 * 内核清单。版本号固定、下载后校验 SHA-256（文档 3）。
 * SHA-256 为首发版本锁定的实测值；其余版本在首次下载时记录并锁定（TOFU），
 * 已记录的哈希再装一次仍会强制校验，避免被中间人替换。
 */
export const KERNEL_CATALOG: KernelRelease[] = [
  {
    version: '158.0.8127.107',
    major: 158,
    url: 'https://github.com/adryfish/fingerprint-chromium/releases/download/158.0.8127.107/ungoogled-chromium_158.0.8127.107-1.1_windows_x64.zip',
    fileName: 'ungoogled-chromium_158.0.8127.107-1.1_windows_x64.zip',
    sizeBytes: 219185550,
    sha256: 'c075b5a28cb07cf1729bd3d85768c8839b839b4202d70e50a030ac41b367056f',
    supportsGpuVendorArgs: false,
    supportsDisableSpoofing: true,
    notes: '默认推荐版本。修复了 150 的 Canvas / WebGL 像素回读崩溃（Crashpad_NotConnectedToHandler）。',
  },
  {
    version: '150.0.7871.186',
    major: 150,
    url: 'https://github.com/adryfish/fingerprint-chromium/releases/download/150.0.7871.186/ungoogled-chromium_150.0.7871.186-1.1_windows_x64.zip',
    fileName: 'ungoogled-chromium_150.0.7871.186-1.1_windows_x64.zip',
    sizeBytes: 193778000,
    sha256: '4d549c326e51ebbabf562fd365eb5380d9d4a81200da2c60f075c688d9a77e03',
    supportsGpuVendorArgs: false,
    supportsDisableSpoofing: true,
    deprecated:
      '该版本开启 Canvas 伪装时，页面读取 Canvas 像素（getImageData / toDataURL）会导致渲染进程崩溃，表现为 Error code: Crashpad_NotConnectedToHandler（上游 issue #104 / #111），请改用 158.0.8127.107。',
    notes: '已弃用：Canvas 回读崩溃。144 起移除 GPU 厂商参数，改用 --disable-spoofing。',
  },
  {
    version: '148.0.7778.215',
    major: 148,
    url: 'https://github.com/adryfish/fingerprint-chromium/releases/download/148.0.7778.215/ungoogled-chromium_148.0.7778.215-1.1_windows_x64.zip',
    fileName: 'ungoogled-chromium_148.0.7778.215-1.1_windows_x64.zip',
    supportsGpuVendorArgs: false,
    supportsDisableSpoofing: true,
    notes: '有对应源码 tag，便于自行编译内核。',
  },
  {
    version: '144.0.7559.132',
    major: 144,
    url: 'https://github.com/adryfish/fingerprint-chromium/releases/download/144.0.7559.132/ungoogled-chromium_144.0.7559.132-1.1_windows_x64.zip',
    fileName: 'ungoogled-chromium_144.0.7559.132-1.1_windows_x64.zip',
    supportsGpuVendorArgs: false,
    supportsDisableSpoofing: true,
    notes: '首个支持 --disable-spoofing 的版本。',
  },
  {
    version: '142.0.7444.175',
    major: 142,
    url: 'https://github.com/adryfish/fingerprint-chromium/releases/download/142.0.7444.175/ungoogled-chromium_142.0.7444.175-1.1_windows_x64.zip',
    fileName: 'ungoogled-chromium_142.0.7444.175-1.1_windows_x64.zip',
    supportsGpuVendorArgs: true,
    supportsDisableSpoofing: false,
    notes: '旧版本，仍支持 --fingerprint-gpu-vendor / --fingerprint-gpu-renderer。',
  },
];

export function findRelease(version: string): KernelRelease | undefined {
  return KERNEL_CATALOG.find((r) => r.version === version);
}

export function defaultRelease(): KernelRelease {
  return KERNEL_CATALOG[0];
}

export interface KernelProgress {
  phase: 'start' | 'download' | 'verify' | 'extract' | 'done' | 'error';
  version: string;
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
  message?: string;
}

export type ProgressFn = (p: KernelProgress) => void;

export interface ResolvedKernel {
  exePath: string;
  version: string;
  source: 'custom' | 'managed' | 'bundled';
  release: KernelRelease | undefined;
}

function kernelDir(paths: AppPaths, version: string): string {
  return join(paths.kernelsDir, version);
}

/** 在目录里找 chrome.exe（压缩包内层可能多一层目录，允许最多 3 层） */
export function findChromeExe(dir: string, depth = 0): string | null {
  if (depth > 3) return null;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return null;
  }
  for (const name of entries) {
    const full = join(dir, name);
    try {
      const st = statSync(full);
      if (st.isFile() && /(chrome|chromium)\.exe$/i.test(name)) return full;
    } catch {
      /* ignore */
    }
  }
  for (const name of entries) {
    const full = join(dir, name);
    try {
      const st = statSync(full);
      if (st.isDirectory()) {
        const hit = findChromeExe(full, depth + 1);
        if (hit) return hit;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** 已安装内核（受管目录） */
export function listInstalled(paths: AppPaths, store: DocStore): KernelInstall[] {
  const regs = store.list<KernelInstall>('kernel_installs');
  const out: KernelInstall[] = [];
  for (const reg of regs) {
    if (reg?.exePath && existsSync(reg.exePath)) out.push(reg);
  }
  return out;
}

export function installedVersion(paths: AppPaths, store: DocStore, version: string): KernelInstall | undefined {
  return listInstalled(paths, store).find((i) => i.version === version);
}

/** 解析实际使用的内核：自定义路径 > 受管安装 > 安装包内置 */
export function resolveKernel(
  paths: AppPaths,
  store: DocStore,
  settings: { kernelVersion: string; customKernelPath: string },
): ResolvedKernel | null {
  if (settings.customKernelPath && existsSync(settings.customKernelPath)) {
    return {
      exePath: settings.customKernelPath,
      version: settings.kernelVersion,
      source: 'custom',
      release: findRelease(settings.kernelVersion),
    };
  }
  const managed = installedVersion(paths, store, settings.kernelVersion);
  if (managed) {
    return {
      exePath: managed.exePath,
      version: managed.version,
      source: 'managed',
      release: findRelease(managed.version),
    };
  }
  // 安装包内置（extraResources/kernel/<version>/…）
  const bundledRoot = join(paths.bundledKernelDir, settings.kernelVersion);
  if (existsSync(bundledRoot)) {
    const exe = findChromeExe(bundledRoot);
    if (exe) {
      return { exePath: exe, version: settings.kernelVersion, source: 'bundled', release: findRelease(settings.kernelVersion) };
    }
  }
  const flat = existsSync(paths.bundledKernelDir) ? findChromeExe(paths.bundledKernelDir) : null;
  if (flat) {
    return { exePath: flat, version: settings.kernelVersion, source: 'bundled', release: findRelease(settings.kernelVersion) };
  }
  return null;
}

/** 带进度、带重定向的下载（Node 内置 fetch） */
async function downloadFile(
  url: string,
  dest: string,
  onProgress: (received: number, total: number) => void,
): Promise<void> {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'FingerprintStudio/1.0' } });
  if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') ?? 0);
  const fileStream = createWriteStream(dest);
  const reader = res.body.getReader();
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (!fileStream.write(Buffer.from(value))) {
        await new Promise<void>((r) => fileStream.once('drain', () => r()));
      }
      onProgress(received, total);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
  }
  onProgress(received, total);
}

async function sha256OfFile(file: string, onProgress?: (percent: number) => void): Promise<string> {
  const hash = createHash('sha256');
  const total = statSync(file).size || 1;
  let read = 0;
  await new Promise<void>((resolve, reject) => {
    const rs = createReadStream(file);
    rs.on('data', (chunk) => {
      hash.update(chunk as Buffer);
      read += (chunk as Buffer).length;
      onProgress?.(Math.min(100, (read / total) * 100));
    });
    rs.on('end', () => resolve());
    rs.on('error', reject);
  });
  return hash.digest('hex');
}

/** 解压 zip：Windows 用 PowerShell Expand-Archive，其他平台用 unzip */
async function extractZip(zipPath: string, destDir: string): Promise<void> {
  mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    const script = [
      '$ErrorActionPreference="Stop"',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      'Expand-Archive -LiteralPath $env:FP_ZIP -DestinationPath $env:FP_DEST -Force',
    ].join('; ');
    let lastErr: unknown;
    for (const exe of ['powershell.exe', 'pwsh.exe', 'pwsh']) {
      try {
        await execFileAsync(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
          env: { ...process.env, FP_ZIP: zipPath, FP_DEST: destDir },
          timeout: 30 * 60 * 1000,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        });
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(`解压失败：${(lastErr as Error)?.message ?? '未知错误'}`);
  }
  await execFileAsync('unzip', ['-o', '-q', zipPath, '-d', destDir], { timeout: 30 * 60 * 1000 });
}

export interface InstallKernelOptions {
  release: KernelRelease;
  paths: AppPaths;
  store: DocStore;
  log?: Logger;
  onProgress?: ProgressFn;
  /** 清单未提供 SHA-256 时用于校验的已知哈希 */
  knownSha256?: string;
  /** 清单没有 SHA-256 时，是否接受首次下载并记录（TOFU） */
  allowTofu?: boolean;
}

/** 下载 → 校验 → 解压 → 注册。任何一步失败都不会留下半成品。 */
export async function installKernel(opts: InstallKernelOptions): Promise<KernelInstall> {
  const { release, paths, store, log } = opts;
  const emit = (p: KernelProgress) => opts.onProgress?.(p);
  const zipPath = join(paths.downloadsDir, release.fileName);
  const staging = kernelDir(paths, release.version) + '.staging';
  mkdirSync(paths.downloadsDir, { recursive: true });
  mkdirSync(paths.kernelsDir, { recursive: true });

  emit({ phase: 'start', version: release.version, percent: 0, message: '准备下载内核' });

  if (!existsSync(zipPath) || statSync(zipPath).size < 1024 * 1024) {
    log?.info('开始下载内核', { version: release.version, url: release.url });
    await downloadFile(release.url, zipPath, (received, total) => {
      emit({
        phase: 'download',
        version: release.version,
        percent: total ? Math.round((received / total) * 100) : 0,
        receivedBytes: received,
        totalBytes: total || release.sizeBytes,
        message: total ? `${fmtBytes(received)} / ${fmtBytes(total)}` : fmtBytes(received),
      });
    });
  }

  const expected = release.sha256 || opts.knownSha256;
  emit({ phase: 'verify', version: release.version, percent: 0, message: '校验 SHA-256' });
  const actual = await sha256OfFile(zipPath, (p) =>
    emit({ phase: 'verify', version: release.version, percent: Math.round(p), message: '校验 SHA-256' }),
  );
  if (expected) {
    if (actual.toLowerCase() !== expected.toLowerCase()) {
      try {
        unlinkSync(zipPath);
      } catch {
        /* ignore */
      }
      throw new Error(`内核校验失败：期望 ${expected}，实际 ${actual}（文件已删除，请重试）`);
    }
    log?.info('内核 SHA-256 校验通过', { version: release.version, sha256: actual });
  } else if (!opts.allowTofu) {
    throw new Error(`清单中缺少 ${release.version} 的 SHA-256，且未授权记录`);
  } else {
    log?.warn('内核首次下载，记录 SHA-256（TOFU）', { version: release.version, sha256: actual });
  }

  emit({ phase: 'extract', version: release.version, percent: 0, message: '解压中（约 180MB 包，需要 1-3 分钟）' });
  rmSync(staging, { recursive: true, force: true });
  await extractZip(zipPath, staging);
  const exe = findChromeExe(staging);
  if (!exe) {
    rmSync(staging, { recursive: true, force: true });
    throw new Error('解压完成但未找到 chrome.exe，压缩包结构可能已变化');
  }
  const exeDir = exe.replace(/\\[^\\]+$/, '');
  const target = kernelDir(paths, release.version);
  rmSync(target, { recursive: true, force: true });
  if (exeDir === staging) {
    renameSync(staging, target);
  } else {
    renameSync(exeDir, target);
    rmSync(staging, { recursive: true, force: true });
  }
  const finalExe = existsSync(join(target, 'chrome.exe')) ? join(target, 'chrome.exe') : findChromeExe(target);
  if (!finalExe) throw new Error('内核安装后未找到可执行文件');

  const install: KernelInstall = {
    version: release.version,
    dir: target,
    exePath: finalExe,
    installedAt: Date.now(),
    sha256: actual,
    sizeBytes: statSync(zipPath).size,
  };
  for (const old of store.list<KernelInstall & { id: string }>('kernel_installs')) {
    if (old.id !== release.version && old.version === release.version) store.remove('kernel_installs', old.id);
  }
  store.put('kernel_installs', { ...install, id: release.version });
  emit({ phase: 'done', version: release.version, percent: 100, message: '内核安装完成' });
  log?.info('内核安装完成', { version: release.version, exe: relative(paths.dataDir, finalExe) });
  return install;
}

/** 删除某个受管内核（用于回退或清理） */
export function removeKernel(paths: AppPaths, store: DocStore, version: string): void {
  store.remove('kernel_installs', version);
  rmSync(kernelDir(paths, version), { recursive: true, force: true });
}
