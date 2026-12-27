import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * 把指定版本的内核预先下载并解压到 build/kernel/<version>/，
 * 这样 electron-builder 打包时可以直接随安装包一起分发（文档 4.5：安装后无需另装依赖）。
 *
 * 用法：node scripts/download-kernel.mjs [version]
 */
const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const corePath = join(project, 'dist', 'core', 'index.cjs');
if (!existsSync(corePath)) {
  console.error('缺少 dist/core/index.cjs，请先执行 node scripts/build.mjs');
  process.exit(1);
}
const core = await import(pathToFileURL(corePath).href);

const version = process.argv[2] ?? core.KERNEL_CATALOG[0].version;
const release = core.findRelease(version);
if (!release) {
  console.error(`未知版本 ${version}。可选：${core.KERNEL_CATALOG.map((r) => r.version).join(', ')}`);
  process.exit(1);
}

const kernelRoot = join(project, 'build', 'kernel');
mkdirSync(kernelRoot, { recursive: true });
const work = join(kernelRoot, '.work');
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, 'downloads'), { recursive: true });

const stubStore = {
  kind: 'json',
  file: join(work, 'stub.json'),
  list: () => [],
  get: () => undefined,
  put: () => {},
  remove: () => false,
  close: () => {},
};

const paths = {
  dataDir: work,
  dbFile: join(work, 'stub.db'),
  logsDir: join(work, 'logs'),
  profilesDir: join(work, 'profiles'),
  kernelsDir: kernelRoot,
  bundledKernelDir: kernelRoot,
  downloadsDir: join(work, 'downloads'),
  trashDir: join(work, 'trash'),
};

console.log(`下载内核 ${release.version} …`);
const install = await core.installKernel({
  release,
  paths,
  store: stubStore,
  allowTofu: true,
  onProgress: (p) => {
    if (p.phase === 'download' || p.phase === 'verify') {
      process.stdout.write(`\r  ${p.phase} ${p.percent}% ${p.message ?? ''}          `);
    } else {
      process.stdout.write(`\n  ${p.phase}: ${p.message ?? ''}\n`);
    }
  },
});
console.log(`\n内核就绪：${install.exePath}`);

// 清理中间文件，只保留解压后的内核目录（安装包体积最小）
const zipPath = join(paths.downloadsDir, release.fileName);
if (existsSync(zipPath)) rmSync(zipPath, { force: true });
rmSync(work, { recursive: true, force: true });

const keep = join(kernelRoot, release.version);
if (!existsSync(join(keep, 'chrome.exe')) && !existsSync(install.exePath)) {
  console.error('内核目录结构异常，请检查');
  process.exit(1);
}
console.log(`已放入 build/kernel/${release.version}/，可直接运行 npm run build:installer 打包。`);
