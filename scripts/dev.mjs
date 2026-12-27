import { build } from 'esbuild';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 开发模式：vite dev server（渲染层热更新）+ esbuild watch（主进程/preload）+ electron。
 * 主进程改动后需要手动重启 electron（脚本会检测并在退出时提示）。
 */
const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const dist = join(project, 'dist');
mkdirSync(dist, { recursive: true });

const define = { 'process.env.NODE_ENV': '"development"' };

async function bundleOnce() {
  await build({
    bundle: true,
    entryPoints: [join(project, 'electron', 'main.ts')],
    outfile: join(dist, 'main.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define,
    sourcemap: true,
    logLevel: 'info',
  });
  await build({
    bundle: true,
    entryPoints: [join(project, 'electron', 'preload.ts')],
    outfile: join(dist, 'preload.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define,
    sourcemap: true,
    logLevel: 'info',
  });
}

const viteBin = join(project, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  console.error('未找到 vite，请先执行 pnpm install');
  process.exit(1);
}

await bundleOnce();
console.log('主进程已打包，启动 vite dev server…');

const vite = spawn(process.execPath, [viteBin, '--port', '5173', '--strictPort'], {
  cwd: project,
  stdio: 'inherit',
});

const url = 'http://127.0.0.1:5173';
async function waitForServer(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

const ok = await waitForServer();
if (!ok) {
  console.error('vite dev server 启动超时');
  vite.kill();
  process.exit(1);
}

const electronBin = join(project, 'node_modules', 'electron', 'dist', 'electron.exe');
if (!existsSync(electronBin)) {
  console.error('未找到 electron 可执行文件，请先执行 pnpm install（需要允许 electron 的安装脚本）');
  vite.kill();
  process.exit(1);
}

const child = spawn(electronBin, [join(dist, 'main.cjs')], {
  cwd: project,
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});

child.on('exit', (code) => {
  vite.kill();
  process.exit(code ?? 0);
});

process.on('SIGINT', () => {
  child.kill();
  vite.kill();
  process.exit(0);
});
