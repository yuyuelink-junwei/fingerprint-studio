# Fingerprint Studio

[简体中文](README.md) | **English**

A Windows desktop launcher built on top of [fingerprint-chromium](https://github.com/adryfish/fingerprint-chromium).
It manages multiple isolated browser environments from a GUI, each with its own reproducible fingerprint parameters
and its own `user-data-dir`.

Stack: Electron 45 + React 19 + Vite 8 + SQLite (Node's built-in `node:sqlite`) + NSIS installer.
Architecture: **launcher + official prebuilt kernel** — the kernel source is *not* modified; fingerprinting is driven
entirely through command-line flags.

## Features

- **Environment management**: create / edit / duplicate / delete, groups, search, batch creation (with proxy rotation),
  JSON import & export (passwords never exported), duplicate-launch protection, start/stop with live status.
- **Fingerprint randomization & customization**
  - A new environment receives a coherent, randomized fingerprint set: OS → OS version → CPU cores → window size →
    region (language + timezone drawn as a matched pair).
  - Stored permanently after creation: the same environment keeps the same fingerprint across restarts; different seeds
    yield different results.
  - Every field can be **locked** (kept when rerolling) or **rerolled individually**. The declared browser version is
    aligned to the heuristic-probe ceiling (151) by default while the kernel keeps its real major version; the launcher
    then overrides the whole UA string with `--user-agent` so `navigator.userAgent`, `Sec-CH-UA` and
    `fullVersionList` all report the same version.
  - Optional "match timezone & language to the proxy exit IP"; the editor shows the final command line in real time plus
    contradiction warnings (e.g. Windows 7 with a new kernel, brand major version mismatch).
- **Kernel flags**: `--fingerprint`, `--fingerprint-platform`, `--fingerprint-platform-version`, `--fingerprint-brand`,
  `--fingerprint-brand-version`, `--fingerprint-hardware-concurrency`, `--lang`, `--accept-lang`, `--timezone`,
  `--proxy-server`, `--disable-non-proxied-udp`, `--window-size`, and `--disable-spoofing=font,audio,canvas,clientrects,gpu`
  on kernel 144+ (kernel ≤142 automatically falls back to `--disable-gpu-fingerprint`).
- **WebRTC policy**: proxy-only (`--disable-non-proxied-udp`) / kernel default / **disable WebRTC**. The disabled mode attaches
  over `--remote-debugging-pipe` (stdio pipes, no local port) and injects into every page before its scripts run:
  `RTCPeerConnection` still exists as a function but throws `NotSupportedError` when called, and `getUserMedia` rejects —
  pages cannot gather ICE candidates.
- **Custom DNS (DoH)**: per-environment **auto** (default) or DNS-over-HTTPS, with presets for Alibaba AliDNS, Tencent
  DNSPod, 360, Google, Cloudflare, OpenDNS, AdGuard, or any `https://` template. In auto mode the launcher probes the
  system resolver first: if a non-existent random hostname still resolves (classic VPN / transparent-proxy **fake-ip**),
  it switches to DoH automatically, because fake-ip answers never leave the machine and detectors report
  `resolver_count=0` ("DNS black hole"). Settings are written to the environment's `Local State`
  (`dns_over_https.mode=secure`) before launch; system DNS and hosts are untouched.
- **Restart**: restart a running environment with one click (close → wait for exit → start again), keeping cookies and
  data while re-applying proxy, DNS and WebRTC settings.
- **Manually loaded extensions**: Settings → Extensions lets you add unpacked extension folders (manifest.json at the root); every environment passes them via `--load-extension` at launch. Presets include Google Account, Chrome Web Store and `chrome://extensions`. Note: the kernel is based on ungoogled Chromium — **Chrome Web Store one-click install is not available** and Chrome built-in sync is unavailable, but **Google website sign-in works** (cookies isolated per environment).
- **Multiple start URLs (presets + custom)**: when creating or editing an environment you can pick several predefined
  sites (the KernoQ blog, shopping sites such as Taobao / JD / Amazon, streaming sites such as YouTube / Netflix /
  Bilibili / iQiyi, music services such as Spotify / NetEase Cloud Music / QQ Music, AI sites such as ChatGPT / Claude /
  Gemini, plus Gmail and Cloudflare) or add any custom address; each URL opens as its own tab in the given order
  (also in the WebRTC-disabled mode).
- **Local authenticated proxy forwarding**: the kernel's `--proxy-server` cannot carry credentials. For every running
  environment the launcher starts a local forwarding proxy on a random `127.0.0.1` port and injects HTTP Basic / SOCKS5
  upstream authentication. **If upstream authentication fails it returns 502 and blocks the launch — never a direct fallback.**
- **Security & privacy**: proxy passwords are encrypted with Windows DPAPI (AES-256-GCM fallback); logs are redacted
  (passwords, cookies, Authorization headers → `***`); local listeners bind to `127.0.0.1` only; renderer uses
  `contextIsolation` with a strict CSP allow-list.
- **Kernel management**: multi-version catalog, download with progress, mandatory SHA-256 verification, atomic
  extraction, side-by-side versions for rollback, custom kernel exe supported.
- **Branding & site**: icon and brand assets come from the [kernoq-brand](https://github.com/yuyuelink-junwei/kernoq-brand)
  repository; official site https://www.kernoq.top; the settings page opens a voluntary Afdian tip page in the system
  browser. The default start page is https://ippure.com.
- **One-click install**: single NSIS installer with the kernel bundled, selectable install directory, desktop shortcut,
  data-preserving upgrades, and an uninstall prompt asking whether to delete user data.
- **Chinese UI** with the open-source [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) font
  (SIL OFL 1.1) bundled, so text renders correctly even on machines without installed CJK fonts.

## Download & install

Get the latest installer from the [Releases](../../releases) page of this repository:

| File | Description |
| --- | --- |
| `FingerprintStudio-Setup-1.1.0-x64.exe` | Single-file installer (launcher + bundled kernel 158.0.8127.107) |
| `FingerprintStudio-Setup-1.1.0-x64.exe.sha256` | SHA-256 checksum of the installer |
| `FingerprintStudio-1.1.0-x64-portable.zip` | Portable zip |

Requirements: Windows 10 / 11 x64.

1. Download the installer to a local disk and double-click it (**do not run it straight from a network share** — Windows
   will refuse to execute it there).
2. The installer is **not code-signed** (no certificate). If SmartScreen shows "Unknown publisher", choose
   "More info → Run anyway".
3. After installation a "KernoQ指纹浏览器" (KernoQ) shortcut appears on the desktop / Start menu. The kernel is
   bundled — no network download needed.

> A portable build `FingerprintStudio-1.1.0-x64-portable.zip` is also offered in the same release (unzip and run
> `FingerprintStudio.exe`).

Upgrades keep your environments and browser data under `%APPDATA%\FingerprintStudio`. Uninstalling asks whether to also
delete user data.

## Usage

1. **Proxies** → "+ Add proxy": enter an HTTP / HTTPS / SOCKS5 endpoint and credentials, then click "Test" and check the
   exit IP, geolocation and latency.
2. **Environments** → "+ New environment" creates a fully randomized fingerprint set. Click "Edit" to tweak basic info,
   bind a proxy, lock or reroll individual fingerprint fields.
3. Click "Launch": the launcher first verifies the exit through its local forwarding proxy, then starts the kernel with
   an independent `user-data-dir`. While running, "Restart" closes and relaunches it.
4. Inside the environment, verify with fingerprint test sites such as `browserleaks.com/ip`, `creepjs`, `pixelscan`,
   `browserscan`.

The full walkthrough is in [docs/使用说明.md](docs/使用说明.md) (Chinese). Limitations are listed [below](#known-limitations).

## Kernel flag mapping

| Setting | Kernel flag | Notes |
| --- | --- | --- |
| Fingerprint seed | `--fingerprint=<32-bit int>` | Master switch that enables fingerprinting |
| OS | `--fingerprint-platform` | `windows` / `macos` / `linux` |
| OS version | `--fingerprint-platform-version` | From the version template |
| Brand / version | `--fingerprint-brand`, `--fingerprint-brand-version` | Chrome / Edge / Opera / Vivaldi / Chromium |
| CPU cores | `--fingerprint-hardware-concurrency` | Constrained by the version template |
| Language | `--lang`, `--accept-lang` | First accept-lang entry always equals `--lang` |
| Timezone | `--timezone` | IANA name, paired with the language by region |
| Proxy | `--proxy-server=http://127.0.0.1:<local port>` | Credentials injected by the launcher's forwarder |
| WebRTC (proxy only) | `--disable-non-proxied-udp` | Default mode, prevents real-IP leaks |
| WebRTC (disabled) | no CLI switch; `--remote-debugging-pipe` + CDP injection | Replaces `RTCPeerConnection` with a throwing stub; first page starts as `about:blank` then navigates |
| Custom DNS | `dns_over_https` in `user-data-dir\Local State` | `{mode:"secure", templates:"https://…/dns-query"}`; `mode:"off"` for system default |
| Spoofing switches | `--disable-spoofing=font,audio,canvas,clientrects,gpu` | Kernel 144+; older kernels fall back |
| Window | `--window-size=W,H` | Window size, **not** a screen-resolution spoof |

## Build from source

Prerequisites: Windows 10/11 x64, Node.js 24.x, pnpm 11.x, Git.

```powershell
pnpm install                       # install dependencies (electron, esbuild, ...)
pnpm dev                           # dev mode (Vite HMR + Electron)
pnpm typecheck                     # type check
node scripts/selftest.mjs          # core logic self-test (25 checks)
node scripts/e2e-launch.mjs        # real kernel launch, end-to-end (headless)
node scripts/e2e-multi.mjs 6       # 6 concurrent environments isolation test
node scripts/e2e-features.mjs      # restart / WebRTC disable / custom DNS end-to-end test
node scripts/e2e-multiurl.mjs      # multiple start URLs open multiple tabs (headed)
node scripts/download-kernel.mjs 158.0.8127.107   # fetch + verify kernel into build/kernel
pnpm build:installer               # produce release/FingerprintStudio-Setup-1.0.0-x64.exe
```

See **[docs/BUILDING.en.md](docs/BUILDING.en.md)** for the detailed build guide (mirrors, signing, troubleshooting)
— also available in [Chinese](docs/BUILDING.zh-CN.md).

## Repository layout

```
fingerprint-studio/
├─ electron/               main process (GUI-free logic is testable standalone)
│  ├─ main.ts              lifecycle, window, exit cleanup, smoke test
│  ├─ preload.ts           single contextBridge API surface
│  ├─ ipc.ts               all IPC channels
│  └─ core/                pure Node logic
│     ├─ templates.ts      OS / version / cores / region templates
│     ├─ fingerprint.ts    randomization, locks, reroll, validation, arg assembly
│     ├─ proxy.ts          local forwarding proxy (injects upstream auth)
│     ├─ geo.ts            exit IP / geolocation via proxy
│     ├─ dpapi.ts          credential encryption
│     ├─ kernel.ts         catalog, download+verify, extract, register, rollback
│     ├─ profiles.ts       environment repository
│     ├─ proxies.ts        proxy repository
│     ├─ launch.ts         start/stop, runtime state, fail-closed blocking
│     ├─ db.ts / settings.ts / paths.ts / logger.ts / types.ts / util.ts
├─ src/                    renderer (React 19 + Vite 8)
│  ├─ App.tsx / main.tsx / api.ts / ui.tsx / styles.css / types.ts
│  └─ pages/               environments / editor / proxies / settings / logs
├─ scripts/                build, test, kernel-download, icon & license generators
├─ build/                  electron-builder resources (icon, NSIS script, license)
├─ resources/              third-party license files shipped with the app
├─ docs/                   usage guide, build guides (zh/en), acceptance record, release notes
├─ index.html  vite.config.ts  tsconfig.json  package.json
```

## Tests

| Command | What it covers | Last result |
| --- | --- | --- |
| `node scripts/selftest.mjs` | fingerprint randomization / reproducibility / locks / language-timezone pairing, flag assembly, validation, log redaction, SQLite, DPAPI, HTTP & SOCKS5 authenticated forwarding, wrong-password blocking, default kernel & migration, WebRTC disable flags, DoH validation and Local State writes | 25/25 pass |
| `node scripts/e2e-launch.mjs` | real kernel launch, isolated data dir written, clean stop | pass |
| `node scripts/e2e-multi.mjs 6` | 6 concurrent environments, distinct directories, all stopped | 6/6 pass |
| `node scripts/e2e-features.mjs` | WebRTC disable injection (page sees `NotSupportedError`), DoH written to Local State, restart (new PID alive) | 9/9 pass |
| `node scripts/e2e-multiurl.mjs` | multiple start URLs → multiple tabs (normal mode and WebRTC-disabled mode) | 2/2 pass |
| `FP_SMOKE=1 dist\main.cjs` (Electron) | renderer, preload bridge, IPC, SQLite, kernel path resolution, font loading | pass |

Details: [docs/验收记录.md](docs/验收记录.md) (Chinese).

## Known limitations

1. **Custom GPU vendor/model** (P2): Chrome 144+ kernels removed `--fingerprint-gpu-vendor` / `--fingerprint-gpu-renderer`;
   only the overall toggle (`--disable-spoofing=gpu`) remains. Custom values would require a kernel patch.
2. **Screen resolution / DPR / geolocation** (P1): no kernel flag exists; would need CDP injection or a kernel patch — not
   implemented in this version.
3. **Memory / plugins**: handled internally by the kernel; shown read-only.
4. **Platform**: Windows 10/11 x64 only for now.
5. **Kernel source**: source for kernel 158 is not public yet; choose tag 148 or older if you want to patch the kernel.
6. **No undetectability guarantee**: fingerprint spoofing only improves consistency and reduces rule hits.
7. **Custom DNS is DoH only**: Chromium has no command-line switch for an arbitrary UDP DNS server; the project uses the
   kernel's native DNS-over-HTTPS support. With a proxy bound, names are normally resolved by the proxy side.
8. **WebRTC disabling is page-level injection**: the stub is installed through CDP, so sophisticated detectors reading
   `Function.prototype.toString` may notice the rewritten API; the proxy-only mode remains a kernel-level restriction.

## Data & security

- Default data directory `%APPDATA%\KernoQ\data` (changeable in Settings; restart required):
  - `fingerprint-studio.db` (SQLite; falls back to a same-shape JSON file if `node:sqlite` is unavailable, with a hint)
  - `environments\<id>\` (per-environment `user-data-dir`)
  - `kernels\<version>\` (managed kernels)
  - `logs\app.log` (rotates at 4 MB, redacted before writing)
- Proxy passwords are encrypted with Windows DPAPI; never echoed in UI or logs.
- Local proxies listen on `127.0.0.1` only.
- Renderer: `contextIsolation: true`, `nodeIntegration: false`, CSP `self`-only.

## Third-party components & licenses

- Kernel `fingerprint-chromium` / Ungoogled Chromium: BSD-3-Clause, copyright their respective authors. This project
  redistributes the official prebuilt binaries unmodified. The original authors provide no support.
- UI font Noto Sans SC: SIL Open Font License 1.1.
- Electron, React, Vite, esbuild, electron-builder and friends: MIT and similar licenses.
- Full list: [resources/THIRD-PARTY-LICENSES.md](resources/THIRD-PARTY-LICENSES.md).

## License

The launcher code in this repository is released under [BSD-3-Clause](LICENSE). Kernel binaries remain under their own
license (see the third-party list).

## Disclaimer

This project is for learning, research and lawful multi-account isolation testing. Fingerprint spoofing is never
undetectable; do not use it for unlawful purposes or to infringe on others' rights. You bear full responsibility for
your use.
