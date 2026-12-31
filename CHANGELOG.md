# Changelog

All notable changes to this project are documented here.
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [1.4.1] - 2026-12-29

### Fixed

- **打开网页中文显示成方框/乱码（又出现）**：根因是环境指纹随机到 `macos` / `linux` 平台时，内核的字体伪装会把系统字体列表替换成
  macOS / Linux 的字体（PingFang、Noto 等），Windows 主机上没有这些字体，网页里的中文全部渲染成方框。
  修复：非 Windows 平台下自动关闭字体伪装（`--disable-spoofing=font`），用真实系统字体渲染；Windows 平台照常按用户配置伪装。
  实测（OCR 截图）：macos / linux 平台修复前为 `囗囗囗…`，修复后与 windows 平台一样正常显示中文。
- 自测 35 项（新增 [12] 组：非 Windows 平台强制关闭字体伪装，Windows 不追加）。

## [1.4.0] - 2026-12-29

### Added

- **扩展程序（手动加载）**：设置页新增「扩展程序」面板，可添加/移除解压后的扩展目录（根目录含 manifest.json），启动环境时自动以
  `--load-extension=目录1,目录2` 传入；目录无效会被忽略。实测该内核支持 `--load-extension`，扩展 content script 可生效。
- 预定义启动 URL 新增：**Google 账号**、**Chrome 应用商店**、**扩展管理页（chrome://extensions）**；启动 URL 现在也允许 `chrome://` 内置页面。
- 自测 34 项（新增 [11] 组 2 项）。

### 说明

- 内置内核基于 ungoogled Chromium：**Google 网页登录可用**（Cookie 按环境隔离），但 **Chrome 应用商店不能在线安装扩展**，
  扩展只能手动加载（上游 issue #22 确认为 ungoogled chromium 特性）；Chrome 内置账号同步不可用。
- 打赏改为打开爱发电网页（v1.3.2 起）：设置页按钮 → 系统浏览器打开爱发电打赏页。

## [1.3.2] - 2026-12-29

### Changed

- **默认启动页改为 `https://ippure.com`**：新建环境的启动 URL 默认是它；旧环境里 `startUrl` 为空或 `about:blank` 且没有显式
  `startUrls` 的，启动器会把默认值迁移过来（用户自己选过的站点不动）。预定义站点「工具」分组也新增「IPPure 纯净度」。
- **打赏改为打开爱发电网页**：不再内嵌二维码（原二维码在部分窗口尺寸下显示不全），设置页「打赏作者」改为按钮，
  点击在系统浏览器单独打开爱发电打赏页。
- 版本号与产物名同步为 `1.3.2`（`KernoQ-Setup-1.3.2-x64.exe`）。

### Fixed

- **窗口控制按钮重复**：窗口原本同时有系统原生标题栏（最小化/最大化/关闭）和界面内自绘标题栏，
  现在改为无边框窗口（`frame: false`），只保留自绘标题栏；标题栏双击同样可最大化/还原。

## [1.3.1] - 2026-12-29

### Changed

- 侧边栏去掉「首期支持 Windows 10/11 x64」，改为「KernoQ官网：www.kernoq.top」，点击即在系统浏览器打开；设置页「关于」同步增加官网入口。

## [1.3.0] - 2026-12-29

### Changed

- **更名为「KernoQ指纹浏览器」**：窗口标题、侧边栏品牌、安装包/快捷方式/关于页统一改名；可执行文件与安装目录保持 ASCII 名 `KernoQ`
  （`KernoQ.exe`、`%LOCALAPPDATA%\Programs\KernoQ`），避免非 ASCII 路径带来的兼容问题。
- **品牌图标**：应用图标改用 [kernoq-brand](https://github.com/yuyuelink-junwei/kernoq-brand) 仓库的 `icons/icon-512.png`，
  生成 256/128/64/48/32/16 六种尺寸的 `build/icon.ico`（安装包、窗口、快捷方式共用）。
- **数据目录迁移**：`%APPDATA%\FingerprintStudio` → `%APPDATA%\KernoQ`，启动时若新目录不存在会自动把旧目录整体改名过去，
  老用户的环境、代理、Cookie 不会丢。
- 去掉侧边栏「首期支持 Windows 10/11 x64」表述，改为展示并可直接点击打开 **KernoQ 官网：www.kernoq.top**；设置页「关于」同步增加官网入口。

### Added

- **多启动 URL（预定义 + 自定义）**：环境新增 `startUrls`，新建/编辑环境时可点选多个预定义站点，也可手动添加任意地址：
  - 常用：KernoQ 博客（https://blog.kernoq.top）、Gmail、Cloudflare、Muse
  - 购物：淘宝 / 天猫 / 京东 / 拼多多 / 1688 / AliExpress / Amazon / eBay / Shopee / Temu / Lazada
  - 影视：YouTube / Netflix / 哔哩哔哩 / 爱奇艺 / 腾讯视频 / 优酷 / 芒果 TV / Disney+
  - 音乐：Spotify / 网易云音乐 / QQ 音乐 / Apple Music / YouTube Music / SoundCloud
  - AI：ChatGPT / Claude / Gemini / Grok / Perplexity
  - 工具：Google / Bing / 百度 / GitHub / X / 微博 / 知乎
  - 启动时按顺序作为多个标签页打开（最多 12 个）；WebRTC 禁用模式下用 CDP 导航首个 URL + `Target.createTarget` 打开其余标签。
- **设置页「打赏作者」**：展示打赏二维码（图片随包内置，`src/assets/donation-qr.jpg`），完全自愿。
- 自测扩充到 32 项（新增预设表覆盖、URL 规整/校验/去重、多 URL 参数与禁用模式起步 3 项）；
  新增 `scripts/e2e-multiurl.mjs`（普通模式与 WebRTC 禁用模式各打开 3 个标签页，2/2 通过）。

### Fixed

- 环境 `startUrl` 与新增的 `startUrls` 保持镜像（`startUrl` 恒等于第一项），旧数据、导入导出与历史脚本不受影响。

## [1.2.0] - 2026-12-28

### Fixed

- **指纹检测站「UA 版本 ↔ 启发式检测版本」判为致命（UA 声明 158、启发式探针只覆盖到 151，major_diff=7）**：
  内核 158.0.8127.107 的真实大版本比检测站的 JS 特性探针表新，UA 里声明 158 会被判定为“追新跑分”。
  现在默认把 UA / Client Hints 声明的版本对齐到探针上限 **151.0.0.0**：传 `--fingerprint-brand-version=151.0.0.0`
  （UA-CH 的 Google Chrome / Chromium 版本一起跟随），并用 `--user-agent=<按平台拼出的完整 UA>` 覆盖 UA 字符串。
  实测页面内 `navigator.userAgent` / `navigator.appVersion`、`userAgentData.brands` / `fullVersionList` /
  `uaFullVersion` 与 `Sec-CH-UA` 请求头全部为 151.0.0.0，不再出现 “UA 158 / Client Hints 151” 自相矛盾。
  内核特性仍是真实 158；在编辑页把「品牌版本」改回内核版本即可恢复原行为（此时不再注入 `--user-agent`）。
- **指纹检测站「DNS 黑洞（VPN fake-ip）」：DNS 查询完全没出网（resolver_count=0）**：
  系统 DNS 被 VPN / 透明代理以 fake-ip 接管时（解析不存在的域名也返回 198.18.x.x），浏览器的域名查询根本不出网，
  检测站因此读到 `resolver_count=0`。现在 DNS 解析默认改为「自动」：启动前用一个随机不存在的域名探测 fake-ip，
  命中则自动改用 DoH（默认 AliDNS）并把 `dns_over_https.mode=secure` 写入该环境的 `Local State`，
  让域名查询真正经 HTTPS 发到公共解析器（实测 `localtest.me` 可解析到真实 `127.0.0.1`）。
- 「品牌版本 ≠ 内核大版本」的校验改为：降版本（对齐探针）放行，高于内核大版本才报错；
  非 Chrome 品牌降版本会提示 UA-CH 里的 Chromium 版本仍跟随内核。

### Added

- 环境「品牌版本」支持**低于内核大版本**（UA 版本对齐），并自动补 `--user-agent` 覆盖，保证 UA 字符串与 Client Hints 一致。
- DNS 解析新增「自动（推荐）」模式；`resolveDnsForLaunch()` 负责 fake-ip 探测、DoH 模板回退，启动日志记录判定结果。
- 升级迁移：旧环境里“品牌版本 = 内核版本”的默认值会按需重写为对齐版本（`realignBrandVersion`，幂等）。
- 自测扩充到 29 项（新增 UA 对齐、`--user-agent` 覆盖、旧数据迁移、DNS 自动 DoH 判定）。
- 新增 `docs/release-notes-v1.2.0.md`。

### Changed

- 内核大版本高于探针上限时，新建环境默认品牌固定为 Chrome：只有 Chrome 品牌能让 UA 字符串与 UA-CH 的
  Chromium 版本一起降版对齐（Edge / Opera / Vivaldi 的 UA-CH 中 Chromium 版本仍跟随内核）。
- 环境编辑页 DNS 选项「系统 / 内核默认」更名为「自动（推荐）」：系统 DNS 正常时用系统 DNS，检测到 fake-ip 时自动 DoH。

## [1.1.0] - 2026-12-27

### Fixed

- **打开网页报 `Error code: Crashpad_NotConnectedToHandler`（如 ping0.cc 的 Cloudflare 验证、WhatsApp / Facebook 登录）**：
  根因是内置内核 150.0.7871.186 在开启 Canvas 伪装时，页面读取 Canvas 像素（`getImageData` / `toDataURL`）会导致渲染进程崩溃；
  该内核未启用 Crashpad，崩溃页因此显示此错误码（上游 fingerprint-chromium issue #104 / #111，已在 158 修复）。
  内置内核升级为 **158.0.8127.107**（SHA-256 已锁定），并将旧设置中残留的 150 自动迁移到 158；150 在版本清单中标记为「已弃用」。
- 默认内核从 150.0.7871.186 改为 158.0.8127.107。

### Added

- **环境重启**：环境列表的运行中环境新增「重启」按钮（IPC `profiles:restart`），关闭旧进程 → 等待退出 → 重新拉起，保留 Cookie / 数据并重新应用 DNS、WebRTC、代理设置；对未运行的环境点击「重启」等同于启动。
- **自定义 DNS（DoH）**：环境编辑 → 网络 → DNS 解析可选「系统 / 内核默认」或「自定义 DNS（DoH）」，支持阿里、腾讯 DNSPod、360、Google、Cloudflare、OpenDNS、AdGuard 预设或自行填写 `https://` 模板地址。
  启动器在拉起内核前把 `dns_over_https`（`mode=secure`）写入该环境用户数据目录的 `Local State`，内核以安全 DNS 解析域名；切回系统默认时写回 `mode=off`，不修改系统 DNS 或 hosts。
- **WebRTC 禁用选项**：环境编辑 → 网络 → WebRTC 策略新增「禁用 WebRTC」。启动器以 `--remote-debugging-pipe`（stdio 管道，不开放本地端口）连接内核，在页面脚本执行前注入脚本，使 `RTCPeerConnection` / `webkitRTCPeerConnection` 调用即抛 `NotSupportedError`，并拦截 `navigator.mediaDevices.getUserMedia`；`typeof RTCPeerConnection` 仍为 `function`。
- 自测扩充到 25 项；新增 `scripts/e2e-features.mjs` 端到端验证重启、WebRTC 禁用与 DoH 落盘。

## [1.0.0] - 2026-12-27

首个公开发布版本。

### Added

- **环境管理**：环境增删改查、复制、分组、搜索、批量新建（代理轮换分配）、JSON 导入导出（不含密码）、防重复启动、启动/关闭与运行状态事件。
- **指纹随机与自定义**：基于种子派生并可复现的指纹；操作系统 / 系统版本 / 品牌 / 品牌版本 / CPU 核心数 / 语言 / Accept-Language / 时区 / 窗口尺寸；字段级锁定与单项重随；语言与时区按区域成对抽取；按代理出口匹配区域；矛盾检测与参数预览。
- **内核参数组装**：`--fingerprint`、`--fingerprint-platform`、`--fingerprint-platform-version`、`--fingerprint-brand`、`--fingerprint-brand-version`、`--fingerprint-hardware-concurrency`、`--lang`、`--accept-lang`、`--timezone`、`--proxy-server`、`--disable-non-proxied-udp`、`--window-size`、`--disable-spoofing=font,audio,canvas,clientrects,gpu`（144+）。
- **本地代理认证转发**：`127.0.0.1` 随机端口转发层，为上游注入 HTTP Basic / SOCKS5 认证；上游失败返回 502 并阻止启动，不回退直连。
- **安全**：代理密码 DPAPI 加密（AES-256-GCM 降级）、日志脱敏、仅本机监听、渲染层上下文隔离与 CSP。
- **内核管理**：版本清单、带进度下载、SHA-256 校验、原子解压、多版本共存可回退、自定义内核路径。
- **界面**：中文界面，内置 Noto Sans SC 开源字体；环境列表 / 三栏编辑页（基础、网络、指纹）/ 代理管理 / 设置 / 日志。
- **安装器**：NSIS 单文件、内置内核、可选安装目录、桌面与开始菜单快捷方式、升级保留用户数据、卸载询问是否删除数据。
- **文档**：中文与英文 README、中文与英文构建说明、使用说明、验收记录、第三方许可清单。

### Fixed

- **安装向导服务条款中文乱码**：改为显式指定 `build/LICENSE.rtf`（`\uNNNN?` Unicode 转义），不再由 NSIS 按系统 ANSI 代码页读取 UTF-8 文本。
- **卸载询问弹窗中文乱码**：`build/installer.nsh` 以 UTF-8 带 BOM 保存。
- **界面中文显示可靠性**：渲染层内置 Noto Sans SC 字体分片，不依赖目标机器安装中文字体。

### Known limitations

- 屏幕分辨率 / DPR / 地理位置伪造（P1）未实现，需 CDP 注入或内核补丁。
- 自定义 GPU 厂商/型号（P2）在 144+ 内核上不可用，只能整体开关。
- 仅支持 Windows 10/11 x64。
- 安装包未做代码签名。

[1.0.0]: ../../releases/tag/v1.0.0
