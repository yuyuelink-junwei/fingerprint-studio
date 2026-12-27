# Fingerprint Studio v1.1.0

**简体中文** | English below

## 指纹浏览器工作台 v1.1.0

修复 `Crashpad_NotConnectedToHandler` 崩溃，并新增环境重启、自定义 DNS、禁用 WebRTC。

### 修复：打开网页报 `Error code: Crashpad_NotConnectedToHandler`

- 现象：访问 ping0.cc（Cloudflare 验证）、WhatsApp / Facebook 登录等需要读取 Canvas 像素的页面时，页面变为错误页并显示该错误码。
- 根因：内置内核 150.0.7871.186 在开启 Canvas 伪装时，页面执行 `fillStyle` + 绘制 + `getImageData()` / `toDataURL()` 会让渲染进程崩溃；该内核未启用 Crashpad，崩溃页因此显示此错误码（上游 fingerprint-chromium issue #104 / #111，维护者已在 158 修复）。
- 修复：**内置内核升级为 158.0.8127.107**（SHA-256 `c075b5a2…` 已锁定），安装包默认使用 158；旧配置中残留的 150 启动时自动迁移到 158，150 在版本清单中标记为已弃用。
- 验证：同一 Canvas 回读用例在 150 上渲染进程崩溃（加 `--disable-spoofing=canvas` 或换 158 即正常）；158 上 Canvas 回读、UA、语言、时区、WebGL 指纹全部正常。

### 新增：环境重启

- 运行中的环境在列表里多了一个「重启」按钮：温和关闭旧窗口 → 等待进程退出 → 重新拉起；Cookie、本地存储保留，代理、DNS、WebRTC、窗口尺寸等设置重新生效。
- 未运行的环境点「重启」等同于启动。新开一个环境重启只需约 2–4 秒。

### 新增：自定义 DNS（DNS-over-HTTPS）

- 环境编辑 → **网络** → DNS 解析：可选「系统 / 内核默认」或「自定义 DNS（DoH）」。
- 内置预设：阿里公共 DNS、腾讯 DNSPod、360 安全 DNS、Google、Cloudflare、OpenDNS、AdGuard；也可自行填写任意 `https://` 开头的 DoH 模板地址。
- 实现方式：启动器在拉起内核前，把 `dns_over_https = { mode: "secure", templates: "<你的地址>" }` 写入该环境用户数据目录（user-data-dir）下的 `Local State`，内核内置解析器即通过该 DoH 解析域名；切回「系统默认」时写回 `mode: "off"`。不修改系统 DNS、hosts 或注册表。
- 说明：Chromium 不提供把任意 UDP DNS 服务器地址作为命令行参数的能力，因此这里的自定义 DNS 采用内核原生支持的 DoH。

### 新增：禁用 WebRTC

- 环境编辑 → **网络** → WebRTC 策略：新增「禁用 WebRTC（屏蔽 RTCPeerConnection）」。
- 启动器以 `--remote-debugging-pipe`（stdio 管道，**不开放任何本地端口**）连接内核，通过 CDP 在每个页面/iframe 的任何脚本执行之前注入拦截脚本：
  `RTCPeerConnection` / `webkitRTCPeerConnection` 仍然存在（`typeof` 为 `function`），但调用 `new RTCPeerConnection()` 会抛出 `NotSupportedError`；`navigator.mediaDevices.getUserMedia` 也被拒绝。页面无法再发起 WebRTC 连接或收集候选地址，从而不会泄漏真实 IP。
- 原有的「仅走代理（--disable-non-proxied-udp）」与「内核默认」保持不变。

### 下载

| 文件 | 说明 |
| --- | --- |
| `FingerprintStudio-Setup-1.1.0-x64.exe` | 单文件安装包（内置 158.0.8127.107 内核，约 280 MB） |
| `FingerprintStudio-Setup-1.1.0-x64.exe.sha256` | SHA-256 校验值 |
| `FingerprintStudio-1.1.0-x64-portable.zip` | 免安装版压缩包 |
| `FingerprintStudio-1.1.0-x64-portable.zip.sha256` | 校验值 |

要求 Windows 10 / 11 x64。安装包**未做代码签名**，SmartScreen 提示时选「更多信息 → 仍要运行」。请先把安装包复制到本地磁盘再运行（勿在 SMB 网络共享上直接执行）。升级安装保留原有环境配置与数据。

---

## Fingerprint Studio v1.1.0 (English)

Fixes the `Crashpad_NotConnectedToHandler` crash and adds environment restart, custom DNS and a WebRTC disable mode.

### Fixed: pages fail with `Error code: Crashpad_NotConnectedToHandler`

- Symptom: on pages that read back Canvas pixels — ping0.cc's Cloudflare challenge, WhatsApp / Facebook sign-in — the tab turns into an error page with this code.
- Root cause: bundled kernel 150.0.7871.186 crashes the renderer when Canvas spoofing is active and a page does `fillStyle` + draw + `getImageData()` / `toDataURL()`. That kernel has Crashpad disabled, so the crash page displays this error code (upstream fingerprint-chromium issues #104 / #111, fixed by the maintainer in 158).
- Fix: **the bundled kernel is upgraded to 158.0.8127.107** (SHA-256 pinned). Existing settings that still point at 150 are migrated automatically on start; 150 stays in the catalog marked as deprecated.
- Verified: the same Canvas readback repro crashes the renderer on 150 (works with `--disable-spoofing=canvas` or on 158); on 158 Canvas readback plus UA / language / timezone / WebGL still behave as configured.

### New: Restart an environment

- Running environments now show a "重启 / Restart" button: gracefully closes the old window, waits for the process to exit and starts it again. Cookies and storage are kept; proxy, DNS, WebRTC and window settings are applied fresh.
- "Restart" on a stopped environment simply starts it.

### New: Custom DNS (DNS-over-HTTPS)

- Environment editor → **Network** → DNS resolution: "System / kernel default" or "Custom DNS (DoH)".
- Presets: Alibaba AliDNS, Tencent DNSPod, 360 Secure DNS, Google, Cloudflare, OpenDNS, AdGuard — or any `https://` DoH template URL.
- How it works: before launching the kernel the launcher writes `dns_over_https = { mode: "secure", templates: "<your URL>" }` into `Local State` of that environment's user-data-dir. Chromium's built-in resolver then resolves through that DoH endpoint. Switching back to system writes `mode: "off"`. System DNS, hosts and the registry are not touched.
- Note: Chromium cannot take an arbitrary UDP DNS server address as a command-line option, so custom DNS is implemented with the kernel's native DoH support.

### New: Disable WebRTC

- Environment editor → **Network** → WebRTC policy: "禁用 WebRTC" (Disable WebRTC).
- The launcher attaches to the kernel over `--remote-debugging-pipe` (stdio pipes — **no local port is opened**) and, before any page script runs, injects into every page and iframe a script that keeps `RTCPeerConnection` / `webkitRTCPeerConnection` present (`typeof` is still `function`) but makes `new RTCPeerConnection()` throw `NotSupportedError`; `navigator.mediaDevices.getUserMedia` is rejected too. Pages can no longer create WebRTC connections or gather ICE candidates, so the real IP cannot leak this way.
- The existing "proxy only (--disable-non-proxied-udp)" and "kernel default" modes are unchanged.

### Downloads

| File | Notes |
| --- | --- |
| `FingerprintStudio-Setup-1.1.0-x64.exe` | Single-file installer with kernel 158.0.8127.107 bundled (~280 MB) |
| `FingerprintStudio-Setup-1.1.0-x64.exe.sha256` | SHA-256 checksum |
| `FingerprintStudio-1.1.0-x64-portable.zip` | Portable zip |
| `FingerprintStudio-1.1.0-x64-portable.zip.sha256` | SHA-256 checksum |

Windows 10 / 11 x64. The installer is **not code-signed** — choose "More info → Run anyway" if SmartScreen warns. Copy it to a local disk before running (do not run from an SMB share). Upgrading keeps your environments and data.
