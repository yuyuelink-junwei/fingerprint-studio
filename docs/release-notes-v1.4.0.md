# KernoQ指纹浏览器 v1.4.0

> 发布日期：2026-12-29
> 安装包：`KernoQ-Setup-1.4.0-x64.exe`（内置内核 158.0.8127.107）
> 免安装：`KernoQ-1.4.0-x64-portable.zip`

本次新增「手动加载扩展程序」与 Google 账号 / Chrome 应用商店入口，方便登录 Google 账号并在各环境使用扩展。

---

## 一、关于「登 Google 账号」和「安装 Chrome 扩展」

内置内核 fingerprint-chromium 基于 **ungoogled Chromium**，有两项限制是与生俱来的（上游维护者明确回复过 issue #22）：

1. **Google 账号（网页登录）可以正常用**：打开 Google 账号页 / Gmail / YouTube 登录即可，登录状态（Cookie）保存在该环境自己的
   `user-data-dir` 里，各环境互相隔离、各自独立，不会串号。
2. **Chrome 应用商店不能在线点击「添加至 Chrome」安装扩展**——这是 ungoogled Chromium 的特性，不是本启动器的 bug；
   扩展只能**手动加载**（解压后的扩展目录，走的正是内核的 `--load-extension` 开关，实测在该内核上有效）。

## 二、新增：扩展程序（手动加载）

- **设置 → 扩展程序（手动加载）**：
  - 「添加扩展目录…」选择一个**解压后的扩展文件夹**（根目录需有 `manifest.json`）；添加时会校验并读取扩展名、版本；
  - 列表显示每个扩展的名称、版本、目录，可逐个「移除」；
  - 已配置的扩展会对**所有环境**生效：启动时自动追加 `--load-extension=目录1,目录2`；目录被删或损坏会被忽略，不影响启动。
- 环境编辑 → 基础 → 启动 URL 的预定义站点新增：
  - **Google 账号** `https://accounts.google.com`
  - **Chrome 应用商店** `https://chromewebstore.google.com`
  - **扩展管理页** `chrome://extensions`（启动 URL 现在也支持 `chrome://` 内置页面）
- 典型流程：
  1. 启动一个环境，打开「Chrome 应用商店」找到想要的扩展 → 用 CRX 下载/解压工具（或扩展源码仓库）得到含 `manifest.json` 的文件夹；
  2. 启动器「设置 → 扩展程序」点「添加扩展目录…」选中该文件夹；
  3. 重启该环境（或新启动一个）→ 扩展自动加载，打开「扩展管理页」可看到已启用的扩展；
  4. 需要登录 Google 时直接在环境里打开 Google 账号页登录即可。

## 三、其它

- 版本号与产物名同步为 `1.4.0`（`KernoQ-Setup-1.4.0-x64.exe` / `KernoQ-1.4.0-x64-portable.zip`）。
- 自测扩充到 **34 项**（新增第 [11] 组 2 项：扩展目录校验与 `--load-extension` 参数拼装、`chrome://` 与 Google/商店预设）。

---

## 验证

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `node scripts/selftest.mjs` | **34/34 通过** |
| 真实内核 + Launcher 端到端：设置中加入测试扩展目录 → 启动 → 页面检查 | `--load-extension` 已传入；扩展 content script 生效（`data-kernoq-ext=e2e-ok`） |
| 打包版冒烟 `FP_SMOKE=1` | ok=true、version=1.4.0、kernel=158.0.8127.107 |

## 已知限制

1. **Chrome 应用商店在线安装不可用**（ungoogled Chromium 特性）：只能按上面的方法手动加载解压后的扩展目录。
2. **Chrome 内置「登录即同步」不可用**：ungoogled Chromium 不带 Google 同步服务；Google 网页登录（Gmail / YouTube / Drive 等）不受影响。
3. 从商店下载 CRX 的具体工具不在本软件范围内，请自行选择可靠来源并确认扩展安全。
4. 仍未做代码签名，SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」。
