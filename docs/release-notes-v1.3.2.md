# KernoQ指纹浏览器 v1.3.2

> 发布日期：2026-12-29
> 安装包：`KernoQ-Setup-1.3.2-x64.exe`（内置内核 158.0.8127.107）
> 免安装：`KernoQ-1.3.2-x64-portable.zip`

本次三项调整：默认启动页改为 IPPure、去掉重复的窗口控制按钮、打赏改为打开爱发电网页。

---

## 1. 默认启动标签页：`about:blank` → `https://ippure.com`

- 新建环境的默认启动 URL 现在是 **https://ippure.com**（IPPure 浏览器纯净度检测页）；预定义站点「工具」分组也新增了「IPPure 纯净度」。
- 旧环境自动迁移：`startUrls` 为空/未设置、且 `startUrl` 为空或 `about:blank` 的环境，启动器会在启动时把默认值改为 ippure.com；
  **用户自己选过的站点（含多 URL）不会被动**。
- 手动把启动 URL 全部移除时，仍然回退到默认页 ippure.com（不再回到 about:blank）。

## 2. 修复窗口控制按钮重复

- 原因：窗口同时启用了系统原生标题栏（自带最小化/最大化/关闭）和界面内自绘标题栏（也有一组 — ▢ ✕），出现两套按钮和两层框。
- 修复：窗口改为无边框（`frame: false`），只保留界面内自绘标题栏；标题栏拖拽区域不变，**双击标题栏可最大化/还原**，窗口仍可拖拽与调整大小。
- 界面顶部的品牌栏现在就是唯一的窗口标题栏：左侧 KernoQ 图标与名称，右侧 — ▢ ✕。

## 3. 打赏改为打开爱发电网页

- 原二维码在部分窗口尺寸下显示不全；现改为设置页「打赏作者」里的一个按钮：
  **打开爱发电打赏页**，点击后在系统浏览器单独打开
  `https://ifdian.net/order/create?user_id=16c7d0eef12811f1ae3e52540083324c&remark=&affiliate_code=`。
- 内嵌二维码图片已从应用中移除；打赏完全自愿，不影响任何功能。

---

## 验证

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `node scripts/selftest.mjs` | 32/32 通过（相关用例已按新默认页更新） |
| 打包版冒烟 `FP_SMOKE=1` | ok=true、version=1.3.2、kernel=158.0.8127.107 |
| 产物内检查 | 含 `frame: false`（无边框）、`https://ippure.com`、`ifdian.net` 打赏链接；不再含 `donation-qr` |

## 升级说明

- 覆盖安装即可，数据目录仍为 `%APPDATA%\KernoQ`，环境/代理/Cookie 保留。
- 已在旧版手动选过多 URL 的环境保持原样；只有仍是默认 about:blank 的环境会改成 ippure.com。
- 仍未做代码签名，SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」。