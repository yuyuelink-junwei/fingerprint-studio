# 构建说明（中文）

[English](BUILDING.en.md) | **简体中文**

本文说明如何从源码构建「指纹浏览器工作台（Fingerprint Studio）」的 Windows 安装包，以及如何运行自测。

## 1. 环境要求

| 项 | 要求 | 本次验证所用版本 |
| --- | --- | --- |
| 操作系统 | Windows 10 / 11 x64 | Windows 10.0.19045 x64 |
| Node.js | 24.x（需要内置 `node:sqlite`） | 24.22.3 |
| pnpm | 11.x | 11.28.5 |
| Git | 任意较新版本（仅获取源码/推送用） | 2.56.1 |
| PowerShell | 5.1 或 7+ | 5.1 / 7 |
| Python（可选） | 3.x + Pillow，仅在重新生成图标时需要 | 3.x |

> 首次安装依赖需要访问 npm registry 与 Electron 镜像（见 `.npmrc` 中的 `electron_mirror`）。

## 2. 获取源码

```powershell
git clone <仓库地址> fingerprint-studio
cd fingerprint-studio
```

仓库**不包含**以下可再生内容（见 `.gitignore`）：`node_modules/`、`dist/`、`release/`、`build/kernel/*`（内核二进制）。内核在构建安装包前需要单独下载（第 5 节）。

## 3. 安装依赖

```powershell
pnpm install
```

注意事项：

1. pnpm 11 默认不执行依赖的安装脚本。若安装后 `node_modules\electron\dist\electron.exe` 不存在，手动补一次：

   ```powershell
   cd node_modules\electron
   node install.js
   cd ../..
   ```

   也可以执行 `pnpm approve-builds` 允许 `electron`、`esbuild`、`electron-winstaller`（`pnpm-workspace.yaml` 的 `onlyBuiltDependencies` 已列出，但个别 pnpm 版本仍需手动确认）。
2. 国内网络慢时可改用镜像：编辑 `.npmrc` 的 `registry` 为 `https://registry.npmmirror.com/`；Electron 二进制镜像已配置为 `https://npmmirror.com/mirrors/electron/`。
3. 若终端里设置了环境变量 `ELECTRON_RUN_AS_NODE=1`，Electron 会以纯 Node 方式运行而报 `Cannot read properties of undefined (reading 'setName')`；运行 Electron 前请清除该变量：

   ```powershell
   Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
   ```

## 4. 开发与检查

```powershell
pnpm dev          # 启动 Vite dev server + Electron（热更新）
pnpm typecheck    # tsc --noEmit
pnpm build        # 仅构建（不打包安装包）
```

`pnpm build` 依次执行：

1. esbuild 打包 `dist/main.cjs`（主进程）
2. esbuild 打包 `dist/preload.cjs`
3. esbuild 打包 `dist/core/index.cjs`（可脱离 Electron 测试的核心逻辑）
4. Vite 构建渲染层到 `dist/renderer/`（含内置 Noto Sans SC 字体分片）

## 5. 下载内核（构建安装包前必需）

安装包需要内置内核。从指纹浏览器上游官方 Release 下载预编译的 Windows x64 内核并放入 `build/kernel/<版本>/`：

```powershell
node scripts/download-kernel.mjs 158.0.8127.107
```

- 下载地址在 `electron/core/kernel.ts` 的版本清单中维护；158.0.8127.107 的 SHA-256 已锁定为
  `c075b5a28cb07cf1729bd3d85768c8839b839b4202d70e50a030ac41b367056f`，校验不通过会中止。
- 解压后目录形如 `build/kernel/158.0.8127.107/chrome.exe`（共 75 个文件，约 468 MB）。
- 需要其他版本时把版本号换成清单里的版本（158 / 150 / 148 / 144 / 142；150 因 Canvas 回读崩溃已弃用，仅留作回退）；未锁定哈希的版本采用首次信任并记录（allow-TOFU）。
- 不内置内核也可以只打 `win-unpacked` 并让用户首次在设置页点「下载安装」，但文档要求的「一键安装即用」需要先完成本步。

## 6. 自测

```powershell
node scripts/selftest.mjs          # 18 项核心逻辑自测（不需要 GUI，不需要内核文件）
node scripts/e2e-launch.mjs        # 端到端：真实拉起内核（headless、不弹窗），需先完成第 5 节
node scripts/e2e-multi.mjs 6       # 并发启动 6 个环境，验证目录隔离与全部关闭
node scripts/e2e-features.mjs      # 重启 / WebRTC 禁用 / 自定义 DNS（DoH）端到端验证
```

可选的应用冒烟（检查渲染层、preload 桥接、IPC、SQLite、内核路径解析、字体加载）：

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:FP_SMOKE = '1'
$env:FP_SHOT_DIR = "$PWD\shots"     # 可选：把界面截图保存到该目录
& node_modules\electron\dist\electron.exe dist\main.cjs
# 退出码 0 表示通过；stdout 会打印 SMOKE_RESULT {...}，同时在临时 userData 目录写入 smoke.json
```

打包后的 exe 同样支持 `FP_SMOKE=1`。

## 7. 构建安装包

```powershell
pnpm build:installer
```

该命令等价于：

```powershell
node scripts/build.mjs
node scripts/make-license-rtf.mjs
electron-builder --win nsis
```

产物（`release/` 目录）：

| 文件 | 说明 |
| --- | --- |
| `FingerprintStudio-Setup-1.2.0-x64.exe` | NSIS 单文件安装包（内置内核 158，约 280 MB） |
| `FingerprintStudio-Setup-1.2.0-x64.exe.blockmap` | 增量更新块映射（electron-builder 自动生成） |
| `win-unpacked\FingerprintStudio.exe` | 免安装目录版（约 790 MB） |

只打目录版：`pnpm build:dir`。

### 7.1 关于许可文件（中文乱码修复）

- `build/LICENSE.txt` 是给人读的 UTF-8 纯文本；**不要**把它直接配置成 NSIS 许可文件。
  NSIS 的 `MUI_PAGE_LICENSE` 对 `.txt` 按系统 ANSI 代码页读取，在中文 Windows（CP936）上会显示为乱码。
- `scripts/make-license-rtf.mjs` 会把 `build/LICENSE.txt` 转成 `build/LICENSE.rtf`：所有非 ASCII 字符写成
  `\uNNNN?` 的 RTF Unicode 转义，由 RichEdit 渲染，与代码页无关。`package.json` 中 `build.nsis.license`
  必须指向 `build/LICENSE.rtf`。`build:installer` 已包含该生成步骤。
- `build/installer.nsh`（卸载询问弹窗里的中文）必须是 **UTF-8 带 BOM**，否则 NSIS 同样会按 ANSI 读错。
  若用编辑器另存该文件，请保留 BOM。

### 7.2 图标与字体

- 应用图标：`build/icon.ico`。重新生成（需 Python + Pillow）：`python scripts/make-icon.py`。
- 界面字体：`@fontsource-variable/noto-sans-sc` 作为 devDependency 安装，`src/main.tsx` 导入后由 Vite 拷入
  `dist/renderer/assets/*.woff2` 并打进 `app.asar`，无需手工处理。

### 7.3 代码签名（可选）

本仓库默认不打签名（没有证书），Windows 会提示未知发布者。有证书时可在 `package.json` 的 `build.win` 中增加
`certificateFile` / `certificatePassword`（或使用环境变量 `CSC_LINK` / `CSC_KEY_PASSWORD`），或配置
`certificateSubjectName` 使用证书存储中的证书。签名后安装包与 `win-unpacked` 下的 exe 都会被签名。

### 7.4 修改版本号

编辑 `package.json` 的 `version` 字段（例如 `1.0.1`），重新执行 `pnpm build:installer`，安装包文件名会自动变为
`FingerprintStudio-Setup-1.0.1-x64.exe`（见 `build.win.artifactName`）。

## 8. 发布到 GitHub Releases

```powershell
git tag v1.2.0
git push origin main --tags
gh release create v1.2.0 release/FingerprintStudio-Setup-1.2.0-x64.exe `
  --title "Fingerprint Studio v1.2.0" --notes-file docs/release-notes-v1.2.0.md
```

建议同时上传校验文件 `FingerprintStudio-Setup-1.2.0-x64.exe.sha256` 与免安装 zip（`portable`）；GitHub Release 单资产上限 2 GB，安装包约 280 MB 可直接上传。
GitHub Release 单个资产上限 2 GB，本安装包约 264 MB 可直接上传。

## 9. 常见问题（Troubleshooting）

| 现象 | 原因 | 解决 |
| --- | --- | --- |
| `Cannot read properties of undefined (reading 'setName')` | 环境变量 `ELECTRON_RUN_AS_NODE=1` | 运行 Electron 前清除该变量 |
| 安装向导服务条款中文乱码 | NSIS 按 ANSI 读了 UTF-8 `.txt` | 使用 `build/LICENSE.rtf`（见 7.1） |
| 卸载确认弹窗中文乱码 | `installer.nsh` 缺 UTF-8 BOM | 以 UTF-8 with BOM 重存 |
| 启动器界面文字显示为方块 / 不可读 | 机器缺少中文字体 | 本项目已内置 Noto Sans SC；若界面无此字体请确认 `dist/renderer/assets/*.woff2` 已生成 |
| `pnpm list --prod ... produced no output` / `pnpm: not recognized`（electron-builder 报错） | electron-builder 通过 PATH 调用 pnpm | 确保 `pnpm` 在 PATH 上，或建一个 `pnpm.cmd` 包装指向 pnpm 的 `bin/pnpm.mjs` 并把其目录加入 PATH |
| `electron.exe` 不存在 | pnpm 跳过了 postinstall | `cd node_modules/electron && node install.js` |
| 在映射网络驱动器（SMB 共享）上无法构建 | 共享卷禁止执行二进制（esbuild/electron-builder 需执行 exe） | 在本地磁盘构建，产物再复制到共享目录 |
| 下载内核很慢或中断 | GitHub Release 下载速度 | 重试 `node scripts/download-kernel.mjs 158.0.8127.107`；脚本支持断点/重下 |
| 安装包体积过大（约 264 MB） | 内置了 433 MB 的内核 | 正常；如需减小可改打便携版并让用户首次在线下载内核 |

## 10. 发布前检查清单

- [ ] `pnpm typecheck` 通过
- [ ] `node scripts/selftest.mjs` 18/18 通过
- [ ] `node scripts/e2e-launch.mjs` 通过（需要 `build/kernel/<version>/chrome.exe`）
- [ ] `pnpm build:installer` 成功，`release/` 下生成新安装包
- [ ] 运行 `FP_SMOKE=1 release\win-unpacked\FingerprintStudio.exe` 通过（退出码 0）
- [ ] 更新 `CHANGELOG.md` 与 `docs/release-notes-vX.Y.Z.md`
- [ ] 确认默认内核不是已弃用的 150.0.7871.186（该版本 Canvas 回读会崩溃，表现为 Crashpad_NotConnectedToHandler）
- [ ] 计算并发布 `*.sha256`（`Get-FileHash release\FingerprintStudio-Setup-1.2.0-x64.exe -Algorithm SHA256`）
