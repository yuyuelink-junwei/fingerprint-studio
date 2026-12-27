import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface AppPaths {
  /** 用户数据根目录 */
  dataDir: string;
  dbFile: string;
  logsDir: string;
  /** 每个环境的 user-data-dir 所在目录 */
  profilesDir: string;
  /** 受管内核安装目录 */
  kernelsDir: string;
  /** 安装包内置内核目录（extraResources/kernel） */
  bundledKernelDir: string;
  downloadsDir: string;
  trashDir: string;
}

export function computePaths(opts: {
  dataDir: string;
  bundledKernelDir: string;
  dbFileName?: string;
}): AppPaths {
  const dataDir = opts.dataDir;
  return {
    dataDir,
    dbFile: join(dataDir, opts.dbFileName ?? 'fingerprint-studio.db'),
    logsDir: join(dataDir, 'logs'),
    profilesDir: join(dataDir, 'environments'),
    kernelsDir: join(dataDir, 'kernels'),
    bundledKernelDir: opts.bundledKernelDir,
    downloadsDir: join(dataDir, 'downloads'),
    trashDir: join(dataDir, 'trash'),
  };
}

export function ensureDirs(p: AppPaths): void {
  for (const dir of [p.dataDir, p.logsDir, p.profilesDir, p.kernelsDir, p.downloadsDir, p.trashDir]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
}

export function profileDataDir(p: AppPaths, profileId: string): string {
  return join(p.profilesDir, profileId);
}
