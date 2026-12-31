# KernoQ指纹浏览器（KernoQ）

**简体中文** | [English](README.en.md)

基于 [fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium) 的 Windows 桌面启动器：
图形界面管理多个互相隔离的浏览器环境，每个环境拥有独立且可复现的指纹参数与独立 `user-data-dir`。

技术栈：Electron 45 + React 19 + Vite 8 + SQLite（Node 内置 `node:sqlite`）+ NSIS 安装包。
采用「启动器 + 官方预编译内核」两层方案：**不修改内核源码**，通过命令行参数驱动指纹。

## 功能特性

- **环境管理**：新建 / 编辑 / 复制 / 删除、分组、搜索、批量新建（可轮换分配代理）、JSON 导入导出（不含密码）、防重复启动、启动/关闭与运行状态。
- **指纹随机与自定义**
  - 默认随机生成一套**互相匹配**的指纹：操作系统 → 系统版本 → CPU 核心数 → 窗口尺寸 → 区域（语言 + 时区成对抽取）。
  - 生成后固定入库，同一环境每次启动保持一致；不同种子产生差异。
- 每个字段可**锁定**（随机时保持不动）或**单项重随**；品牌版本（UA 声明版本）默认对齐启发式检测探针可识别的上限 **151.0.0.0**（内核特性仍是 158），并自动追加 `--user-agent` 让 UA 字符串与 Client Hints 完全一致；也可手填内核版本随时改回。
  - 可选「按代理出口 IP 自动匹配时区与语言」；编辑页实时显示最终命令行与矛盾提示（如 Windows 7 配新内核、品牌主版本与内核不一致）。
- **内核参数**：`--fingerprint`、`--fingerprint-platform`、`--fingerprint-platform-version`、`--fingerprint-brand`、`--fingerprint-brand-version`、`--fingerprint-hardware-concurrency`、`--lang`、`--accept-lang`、`--timezone`、`--proxy-server`、`--disable-non-proxied-udp`、`--window-size`，以及 144+ 的 `--disable-spoofing=font,audio,canvas,clientrects,gpu`（142 及以下自动退化为 `--disable-gpu-fingerprint`）。
- **WebRTC 策略**：仅走代理（`--disable-non-proxied-udp`）/ 内核默认 / **禁用 WebRTC**。禁用模式经 `--remote-debugging-pipe`（stdio 管道，不开放本地端口）在每个页面脚本执行前注入拦截：`RTCPeerConnection` 仍存在但调用即抛 `NotSupportedError`，`getUserMedia` 被拒绝，页面无法收集候选地址。
- **自定义 DNS（DoH）与 DNS 黑洞防护**：每个环境可选择「自动（默认）」或 DNS-over-HTTPS，内置阿里 / 腾讯 DNSPod / 360 / Google / Cloudflare / OpenDNS / AdGuard 预设，也可填写任意 `https://` 模板；启动前写入该环境 user-data-dir 的 `Local State`（`dns_over_https.mode=secure`），不改系统 DNS / hosts。
  自动模式会在拉起内核前解析一个不存在的随机域名：若系统 DNS 返回了地址（VPN / 透明代理的 fake-ip），说明浏览器的域名查询根本没有出网（检测站会读到 `resolver_count=0`），此时自动改用 DoH 解析，让查询真正经 HTTPS 发往公共解析器。
- **环境重启**：运行中的环境可一键重启（关闭旧进程 → 等待退出 → 重新拉起），保留 Cookie 与数据并重新应用代理、DNS、WebRTC 设置。
- **手动加载扩展程序**：设置 → 扩展程序，添加解压后的扩展目录（根目录含 `manifest.json`），所有环境启动时以 `--load-extension` 加载；预定义 URL 新增 Google 账号、Chrome 应用商店、`chrome://extensions`。注意：内核基于 ungoogled Chromium，**Chrome 应用商店不能在线安装扩展**、Chrome 内置同步不可用，但 **Google 网页登录可用**（Cookie 按环境隔离）。
- **多启动 URL（预定义 + 自定义）**：新建 / 编辑环境时可点选多个预定义站点（KernoQ 博客、淘宝 / 京东 / Amazon 等购物站，YouTube / Netflix / B站 / 爱奇艺等影视站，Spotify / 网易云 / QQ 音乐等音乐站，ChatGPT / Claude / Gemini 等 AI 站点，Gmail / Cloudflare 等常用站），也可手动添加任意地址；启动时按顺序打开为多个标签页（WebRTC 禁用模式下同样支持）。
- **本地代理认证转发**：内核的 `--proxy-server` 不支持带账号密码的代理，因此启动器为每个运行环境在 `127.0.0.1` 随机端口起一个本地转发代理，由它向上游注入 HTTP Basic / SOCKS5 认证；**上游认证失败直接返回 502 并阻止启动，绝不回退直连**。
- **安全与隐私**：代理密码用 Windows DPAPI 加密存库（不可用时降级 AES-256-GCM）；日志统一脱敏（密码 / Cookie / Authorization 一律替换为 `***`）；本地监听只绑定 `127.0.0.1`；渲染层 `contextIsolation` + CSP 白名单。
- **内核管理**：多版本清单、带进度下载、强制 SHA-256 校验、原子解压、多版本并存可随时回退、支持指定自定义内核 exe。
- **一键安装**：NSIS 单文件安装包已内置内核，安装目录可选、创建桌面快捷方式、升级保留数据、卸载询问是否删除用户数据。
- **品牌与官网**：图标与品牌资源取自 [kernoq-brand](https://github.com/yuyuelink-junwei/kernoq-brand) 仓库；官网 https://www.kernoq.top；设置页「打赏作者」按钮会在系统浏览器单独打开爱发电打赏页（完全自愿）。默认启动页为 https://ippure.com。
- **界面全中文**，并内置开源字体 [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC)（SIL OFL 1.1），不依赖目标机器是否装有中文字体。

## 下载与安装

前往本仓库的 [Releases](../../releases) 页面下载最新安装包：

| 文件 | 说明 |
| --- | --- |
| `KernoQ-Setup-1.3.0-x64.exe` | 单文件安装包（启动器 + 内置内核 158.0.8127.107） |
| `KernoQ-Setup-1.3.0-x64.exe.sha256` | 安装包 SHA-256 校验值 |
| `KernoQ-1.3.0-x64-portable.zip` | 免安装版压缩包 |

要求：Windows 10 / 11 x64。

1. 下载安装包到本地磁盘后双击运行（**不要从网络共享目录直接运行**，Windows 会拒绝执行）。
2. 安装包**未做代码签名**（无证书），SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」。
3. 安装完成后桌面/开始菜单出现「KernoQ指纹浏览器」快捷方式，启动即可；内核已内置，无需联网下载。

> 也可下载 `KernoQ-1.3.0-x64-portable.zip`（免安装版，解压后运行 `FingerprintStudio.exe`）。

升级安装会保留 `%APPDATA%\FingerprintStudio` 下的环境配置与浏览器数据；卸载时会弹窗询问是否同时删除用户数据。

## 使用

1. **代理管理** → 「+ 添加代理」填写 HTTP / HTTPS / SOCKS5 地址与账号密码 → 点「测试」确认显示出口 IP、归属地与延迟。
2. **环境列表** → 「+ 新建环境」自动随机生成一整套指纹；点「编辑」可调整基础信息、绑定代理、逐项锁定/重随指纹。
3. 点「启动」：启动器先经本地转发层验证出口，再用独立 `user-data-dir` 拉起内核。运行中可点「重启」重新应用设置。
4. 在环境内访问指纹检测站点核对：如 `browserleaks.com/ip`、`creepjs`、`pixelscan`、`browserscan`。

完整操作请见 [docs/使用说明.md](docs/使用说明.md)。已知限制见 [README 末尾](#已知限制)。

## 内核参数映射

| 配置项 | 内核参数 | 说明 |
| --- | --- | --- |
| 指纹种子 | `--fingerprint=<32 位整数>` | 启用指纹功能的总开关 |
| 操作系统 | `--fingerprint-platform` | `windows` / `macos` / `linux` |
| 系统版本 | `--fingerprint-platform-version` | 取自版本模板 |
| 浏览器品牌 / 版本 | `--fingerprint-brand`、`--fingerprint-brand-version` | Chrome / Edge / Opera / Vivaldi / Chromium |
| CPU 核心数 | `--fingerprint-hardware-concurrency` | 受版本模板约束 |
| 语言 | `--lang`、`--accept-lang` | accept-lang 首项恒等于 `--lang` |
| 时区 | `--timezone` | IANA 名称，与语言按区域成对 |
| 代理 | `--proxy-server=http://127.0.0.1:<本地端口>` | 认证由启动器本地转发层注入 |
| WebRTC（仅走代理） | `--disable-non-proxied-udp` | 默认模式，防真实 IP 泄漏 |
| WebRTC（禁用） | 无命令行开关；`--remote-debugging-pipe` + CDP 注入 | 启动前把 `RTCPeerConnection` 换成抛 `NotSupportedError` 的桩，首屏以 `about:blank` 启动后再导航 |
| 自定义 DNS | 写入 `user-data-dir\Local State` 的 `dns_over_https` | `{mode:"secure", templates:"https://…/dns-query"}`；自动模式下探测到 fake-ip 才启用 DoH，否则 `mode:"off"` |
| 伪装开关 | `--disable-spoofing=font,audio,canvas,clientrects,gpu` | 内核 144+ 支持；142 及以下退化 |
| 窗口 | `--window-size=W,H` | 窗口尺寸，**不是**屏幕分辨率伪装 |
| 启动 URL | 位置参数（可多个） | 按顺序作为多个标签页打开；WebRTC 禁用模式改用 CDP 导航 + `Target.createTarget` |

## 从源码构建

环境要求：Windows 10/11 x64、Node.js 24.x、pnpm 11.x、Git。

```powershell
pnpm install                       # 安装依赖（含 electron、esbuild）
pnpm dev                           # 开发模式（Vite 热更新 + Electron）
pnpm typecheck                     # 类型检查
node scripts/selftest.mjs          # 核心逻辑自测（35 项）
node scripts/e2e-launch.mjs        # 真机拉起内核的端到端测试（headless）
node scripts/e2e-multi.mjs 6       # 并发 6 个环境隔离测试
node scripts/e2e-features.mjs      # 重启 / WebRTC 禁用 / 自定义 DNS 端到端测试
node scripts/e2e-multiurl.mjs      # 多启动 URL → 多标签页（有界面）
node scripts/download-kernel.mjs 158.0.8127.107   # 下载并校验内核到 build/kernel
pnpm build:installer               # 生成 release/KernoQ-Setup-1.3.0-x64.exe
```

详细的构建说明（含镜像、签名、常见问题）见 **[docs/BUILDING.zh-CN.md](docs/BUILDING.zh-CN.md)**（[English](docs/BUILDING.en.md)）。

## 目录结构

```
fingerprint-studio/
├─ electron/               主进程（不依赖 GUI 的逻辑可单独测试）
│  ├─ main.ts              生命周期、窗口、退出清理、冒烟自检
│  ├─ preload.ts           contextBridge 暴露的唯一 API 面
│  ├─ ipc.ts               全部 IPC 通道
│  └─ core/                纯 Node 逻辑
│     ├─ templates.ts      OS/版本/核心数/区域组合模板
│     ├─ fingerprint.ts    随机、锁定、重随、矛盾检测、参数组装
│     ├─ proxy.ts          本地代理转发（注入上游认证）
│     ├─ geo.ts            经代理探测出口 IP/归属地
│     ├─ dpapi.ts          凭据加密
│     ├─ kernel.ts         内核清单、下载校验、解压、注册、回退
│     ├─ profiles.ts       环境仓库
│     ├─ proxies.ts        代理仓库
│     ├─ launch.ts         启动/关闭、运行态、失败阻断
│     ├─ db.ts / settings.ts / paths.ts / logger.ts / types.ts / util.ts
├─ src/                    渲染层（React 19 + Vite 8）
│  ├─ App.tsx / main.tsx / api.ts / ui.tsx / styles.css / types.ts
│  └─ pages/               环境列表 / 环境编辑 / 代理管理 / 设置 / 日志
├─ scripts/                构建、测试、内核下载、图标与许可生成脚本
├─ build/                  electron-builder 资源（icon、NSIS 脚本、许可）
├─ resources/              随包分发的第三方许可
├─ docs/                   使用说明、构建说明（中/英）、验收记录、发布说明
├─ index.html  vite.config.ts  tsconfig.json  package.json
```

## 测试

| 命令 | 内容 | 最近一次结果 |
| --- | --- | --- |
| `node scripts/selftest.mjs` | 指纹随机/可复现/锁定/语言时区配对、参数组装、矛盾检测、脱敏、SQLite、DPAPI、HTTP 与 SOCKS5 认证转发、错误密码阻断、内核默认版本与迁移、WebRTC 禁用参数、DoH 校验与 Local State 写入、UA 版本对齐与迁移、DNS 自动 DoH 决策 | 35/35 通过 |
| `node scripts/e2e-launch.mjs` | 真实拉起内核、独立数据目录落盘、关闭后状态归零 | 通过 |
| `node scripts/e2e-multi.mjs 6` | 并发 6 个环境、目录互不相同、全部可关闭 | 6/6 通过 |
| `node scripts/e2e-features.mjs` | WebRTC 禁用注入（页面脚本看到 `NotSupportedError`）、DoH 写入 Local State、重启（PID 变化且存活） | 9/9 通过 |
| `node scripts/e2e-multiurl.mjs` | 多启动 URL → 多标签页（普通模式与 WebRTC 禁用模式） | 2/2 通过 |
| `FP_SMOKE=1 dist\main.cjs`（Electron） | 渲染层、preload 桥接、IPC、SQLite、内核路径解析、字体加载 | 通过 |

详细记录见 [docs/验收记录.md](docs/验收记录.md)。

## 已知限制

1. **GPU 厂商/型号自定义**（P2）：Chrome 144+ 内核移除了 `--fingerprint-gpu-vendor` / `--fingerprint-gpu-renderer`，只能整体开关（`--disable-spoofing=gpu`）。要自定义需改内核补丁。
2. **屏幕分辨率 / DPR / 地理位置**（P1）：内核无对应命令行参数，需 CDP 注入或内核补丁，本项目暂未实现。
3. **内存 / 插件**：内核按内置逻辑处理，界面只展示不可改。
4. **官网**：https://www.kernoq.top （版本发布与使用说明）。
5. **内核源码**：158 的内核源码尚未公开；自行打补丁请选择 148 及更早的 tag。
6. **不能保证不被识别**：指纹伪装只能提高一致性、降低被规则命中的概率。
7. **自定义 DNS 仅支持 DoH**：Chromium 不支持把任意 UDP DNS 服务器地址作为命令行参数，本项目通过内核原生的安全 DNS（DNS-over-HTTPS）实现；已绑定代理时域名通常由代理端解析，此时 DNS 是否出网取决于上游代理。
8. **UA 声明版本与内核版本可以不同**：默认把 UA / Client Hints 声明的 Chrome 主版本对齐到启发式检测探针可识别的上限（151），内核特性仍是真实大版本（158）。如果检测站更新了探针表，可在环境编辑里把「品牌版本」改回内核版本。
9. **WebRTC 禁用是页面层注入**：通过 CDP 注入的桩函数实现，高级指纹检测站点（如读取 `Function.prototype.toString`）可能识别出 API 被改写；仅走代理模式仍然是内核级限制。

## 数据与安全

- 数据目录默认 `%APPDATA%\FingerprintStudio\data`，可在设置页修改（重启生效）：
  - `fingerprint-studio.db`（SQLite；无 `node:sqlite` 时降级为同结构 JSON 并给出提示）
  - `environments\<环境id>\`（各环境 `user-data-dir`）
  - `kernels\<版本>\`（受管内核）
  - `logs\app.log`（超过 4 MB 自动轮转，写入前脱敏）
- 代理密码经 Windows DPAPI 加密存储，界面与日志不回显。
- 本地代理只监听 `127.0.0.1`。
- 渲染层 `contextIsolation: true`、`nodeIntegration: false`、CSP 仅允许 `self`。

## 第三方组件与许可

- 内核 `fingerprint-chromium` / Ungoogled Chromium：BSD-3-Clause，版权归原作者所有，本项目仅原样分发官方预编译二进制。原作者不提供技术支持。
- 界面字体 Noto Sans SC：SIL Open Font License 1.1。
- Electron、React、Vite、esbuild、electron-builder 等：MIT 等许可。
- 完整清单见 [resources/THIRD-PARTY-LICENSES.md](resources/THIRD-PARTY-LICENSES.md)。

## 许可证

本项目启动器代码以 [BSD-3-Clause](LICENSE) 许可发布。内核二进制遵循其原有许可（见第三方许可清单）。

## 免责声明

本项目仅供学习、研究与合法的多账号隔离测试使用。指纹伪装并非不可检测，请勿用于违反法律法规或侵犯他人权益的用途；使用者自行承担全部责任。
