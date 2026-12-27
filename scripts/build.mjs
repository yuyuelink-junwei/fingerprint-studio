import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const dist = join(project, 'dist');

const common = {
  bundle: true,
  sourcemap: false,
  logLevel: 'info',
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
};

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

console.log('[1/4] 打包主进程 dist/main.cjs');
await build({
  ...common,
  entryPoints: [join(project, 'electron', 'main.ts')],
  outfile: join(dist, 'main.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});

console.log('[2/4] 打包 preload dist/preload.cjs');
await build({
  ...common,
  entryPoints: [join(project, 'electron', 'preload.ts')],
  outfile: join(dist, 'preload.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});

console.log('[3/4] 打包可测试内核逻辑 dist/core/index.cjs');
await build({
  ...common,
  entryPoints: [join(project, 'electron', 'core', 'index.ts')],
  outfile: join(dist, 'core', 'index.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node22',
});

console.log('[4/4] 构建渲染层 dist/renderer');
const viteBin = join(project, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  console.error('未找到 vite，请先执行 pnpm install');
  process.exit(1);
}
const res = spawnSync(process.execPath, [viteBin, 'build'], { cwd: project, stdio: 'inherit' });
if (res.status !== 0) {
  console.error('渲染层构建失败');
  process.exit(res.status ?? 1);
}
if (!existsSync(join(dist, 'renderer', 'index.html'))) {
  console.error('渲染层产物缺失：dist/renderer/index.html');
  process.exit(1);
}
console.log('构建完成 →', dist);
