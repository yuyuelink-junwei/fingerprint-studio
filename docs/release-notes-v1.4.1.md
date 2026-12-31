# KernoQ指纹浏览器 v1.4.1

> 发布日期：2026-12-29
> 安装包：`KernoQ-Setup-1.4.1-x64.exe`（内置内核 158.0.8127.107）
> 免安装：`KernoQ-1.4.1-x64-portable.zip`

修复：**浏览器打开网页中文显示成方框/乱码（又出现）**。

## 根因

- 环境指纹会随机挑 `windows / macos / linux` 三种平台之一。
- 内核在 `--fingerprint-platform=macos` 或 `linux` 时，**字体伪装**会把系统字体列表替换成该平台的字体
  （PingFang SC、Noto Sans CJK 等）——这些字体在 Windows 主机上并不存在，于是网页里的中文全部渲染成方框（豆腐块），看起来就是“乱码”。
- 本机实测（有界面截图 + OCR）：
  - `--fingerprint-platform=macos` / `linux`：文字识别为 `囗二囗二囗二…`（全方框）
  - `--fingerprint-platform=windows`：`中文测试：你好，世界！…`（正常）
  - `--fingerprint-platform=macos` 再加 `--disable-spoofing=font`：恢复正常
- 上游 fingerprint-chromium issue #19 有同类反馈：字体指纹是“随机减少系统字体”实现的，在 Windows 上去掉了必要字体。

## 修复

- 启动器在生成内核参数时：**非 Windows 平台（macos / linux）自动追加字体伪装关闭项** `--disable-spoofing=font`，
  用真实系统字体渲染；Windows 平台保持原样（仍按用户配置伪装字体）。
- 已创建的 macOS / Linux 平台环境无需重建，下次启动自动生效。
- 编辑页 → 指纹 → 伪装开关下方会提示：「当前是 macos 平台指纹：Windows 上缺少该平台的系统字体，字体伪装会自动关闭…」。
- 参数预览里 `--disable-spoofing` 会显示 `font`。

## 验证

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `node scripts/selftest.mjs` | **35/35 通过**（新增 [12] 组：非 Windows 平台强制关闭字体伪装，Windows 不追加） |
| 真实内核 + `buildChromiumArgs` 端到端（有界面截图 + OCR） | windows / macos / linux 三个平台中文均正常显示 `中文测试：你好，世界！指纹浏览器设置代理环境` |
| 打包版冒烟 `FP_SMOKE=1` | ok=true、version=1.4.1、kernel=158.0.8127.107 |

## 说明

- 该修复优先保证网页中文正常显示；macOS / Linux 平台环境下字体指纹（`document.fonts` 列表）会反映真实 Windows 字体，
  与 UA 平台声明存在不一致，这是在不改内核的前提下避免中文乱码的取舍。
- 若自行在旧内核（<144，不支持 `--disable-spoofing`）上使用 macOS/Linux 平台，仍可能出现方框，请升级内置内核。
