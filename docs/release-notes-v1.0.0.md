# Fingerprint Studio v1.0.0

**简体中文** | English below

## 指纹浏览器工作台 v1.0.0（首个公开版本）

基于 [fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium) 的 Windows 桌面启动器：Electron + React + SQLite，中文界面。

### 本次发布内容

- **环境管理**：新建 / 编辑 / 复制 / 删除、分组、搜索、批量新建、JSON 导入导出、防重复启动、独立 `user-data-dir`。
- **指纹随机与自定义**：默认随机生成互相匹配的一整套指纹并固定保存；字段级锁定、单项重随；语言与时区按区域成对；可按代理出口 IP 自动匹配；实时参数预览与矛盾提示。
- **内核参数**：`--fingerprint` 系列、`--lang` / `--accept-lang` / `--timezone`、`--proxy-server`、`--disable-non-proxied-udp`、144+ 的 `--disable-spoofing=font,audio,canvas,clientrects,gpu`。
- **本地代理认证转发**：内核不支持带账号密码的代理；启动器在 `127.0.0.1` 随机端口做认证转发（HTTP Basic / SOCKS5），上游失败即用 502 阻止启动，绝不回退直连。
- **安全**：代理密码 DPAPI 加密、日志脱敏、仅本机监听、渲染层隔离 + CSP。
- **内核管理**：多版本下载与 SHA-256 校验、并存可回退、自定义内核路径。
- **安装器**：NSIS 单包已内置内核 150.0.7871.186，装完即用；升级保留数据、卸载询问是否删除数据。

### 下载

| 文件 | 说明 |
| --- | --- |
| `FingerprintStudio-Setup-1.0.0-x64.exe` | 单文件安装包（内置内核，约 264 MB） |
| `FingerprintStudio-Setup-1.0.0-x64.exe.sha256` | SHA-256 校验值 |

要求 Windows 10 / 11 x64。安装包**未做代码签名**，SmartScreen 提示时选「更多信息 → 仍要运行」。请先把安装包复制到本地磁盘再运行（勿在 SMB 网络共享上直接执行）。

### 已知限制

- 屏幕分辨率 / DPR / 地理位置伪造未实现（需 CDP 或内核补丁）。
- 144+ 内核不支持自定义 GPU 厂商/型号，只能整体开关 GPU 伪装。
- 仅 Windows 10/11 x64；不能保证不被任何站点识别。

---

## Fingerprint Studio v1.0.0 (first public release)

A Windows desktop launcher built on [fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium):
Electron + React + SQLite, Chinese UI.

### What's in this release

- **Environment management**: create / edit / duplicate / delete, groups, search, batch creation, JSON import & export, duplicate-launch protection, isolated `user-data-dir` per environment.
- **Fingerprint randomization & customization**: coherent randomized fingerprint set stored permanently; per-field locks and individual rerolls; language and timezone drawn as a matched region pair; optional matching to the proxy exit IP; live flag preview and contradiction warnings.
- **Kernel flags**: `--fingerprint*` family, `--lang` / `--accept-lang` / `--timezone`, `--proxy-server`, `--disable-non-proxied-udp`, and `--disable-spoofing=font,audio,canvas,clientrects,gpu` on 144+.
- **Local authenticated proxy forwarding**: the kernel's proxy flag cannot carry credentials, so the launcher forwards through a random `127.0.0.1` port and injects HTTP Basic / SOCKS5 auth. Upstream failure returns 502 and blocks launch — never a direct fallback.
- **Security**: proxy passwords encrypted with DPAPI, redacted logs, loopback-only listeners, isolated renderer with CSP.
- **Kernel manager**: multi-version download with SHA-256 verification, side-by-side rollback, custom kernel path.
- **Installer**: single NSIS package with kernel 150.0.7871.186 bundled — works immediately after install; upgrades preserve data; uninstall asks about user data.

### Download

| File | Notes |
| --- | --- |
| `FingerprintStudio-Setup-1.0.0-x64.exe` | Single-file installer (kernel bundled, ~264 MB) |
| `FingerprintStudio-Setup-1.0.0-x64.exe.sha256` | SHA-256 checksum |

Windows 10 / 11 x64. The installer is **not code-signed** — if SmartScreen warns, choose "More info → Run anyway". Copy it to a local disk before running (do not execute from an SMB share).

### Known limitations

- Screen resolution / DPR / geolocation spoofing is not implemented (would need CDP or kernel patches).
- Kernel 144+ no longer supports custom GPU vendor/model — only the overall GPU toggle.
- Windows 10/11 x64 only; no guarantee against every detection.
