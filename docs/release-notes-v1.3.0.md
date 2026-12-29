# KernoQ指纹浏览器 v1.3.0

> 发布日期：2026-12-29
> 安装包：`KernoQ-Setup-1.3.0-x64.exe`（内置内核 158.0.8127.107）
> 免安装：`KernoQ-1.3.0-x64-portable.zip`

本版是**品牌化 + 体验增强**版本：改名为 KernoQ指纹浏览器、换用 kernoq-brand 仓库的图标、新增多启动 URL 选择、设置页加入打赏二维码，并把侧边栏改为可直接点击的「KernoQ官网：www.kernoq.top」入口。

---

## 一、品牌与命名

| 项 | 旧 | 新 |
| --- | --- | --- |
| 显示名 | 指纹浏览器工作台 | **KernoQ指纹浏览器** |
| 可执行文件 | `FingerprintStudio.exe` | `KernoQ.exe` |
| 安装目录 | `…\Programs\FingerprintStudio` | `…\Programs\KernoQ` |
| 安装包 | `FingerprintStudio-Setup-…` | `KernoQ-Setup-1.3.0-x64.exe` |
| 数据目录 | `%APPDATA%\FingerprintStudio` | `%APPDATA%\KernoQ` |

- 图标取自 [kernoq-brand](https://github.com/yuyuelink-junwei/kernoq-brand) 的 `icons/icon-512.png`，
  生成了 256/128/64/48/32/16 六种尺寸的 `build/icon.ico`，安装包、窗口、桌面快捷方式共用。
- **数据自动迁移**：首次启动时若 `%APPDATA%\KernoQ` 不存在、而旧的 `%APPDATA%\FingerprintStudio` 存在，
  启动器会在窗口创建前把旧目录整体改名过去，环境 / 代理 / Cookie 全部保留。
- 可执行文件与安装目录刻意保持 ASCII（`KernoQ`），避免中文路径在第三方工具链里出问题；中文只出现在显示名与快捷方式上。

---

## 二、多启动 URL（预定义 + 自定义）

环境新增 `startUrls` 字段。新建 / 编辑环境时会出现「启动 URL（可多选）」选择器：

- **点选预定义站点**：再点一次即取消，顺序就是标签页打开顺序；
- **手动添加**：输入框里填任意地址，不写 `https://` 会自动补全，非法地址（如 `javascript:`）会被拒绝；
- **上限 12 个**，留空则打开 `about:blank`。

预定义分组（节选）：

| 分组 | 内容 |
| --- | --- |
| 常用 | **KernoQ 博客**（https://blog.kernoq.top）、Gmail、Cloudflare、Muse |
| 购物 | 淘宝、天猫、京东、拼多多、1688、AliExpress、Amazon、eBay、Shopee、Temu、Lazada |
| 影视 | YouTube、Netflix、哔哩哔哩、爱奇艺、腾讯视频、优酷、芒果 TV、Disney+ |
| 音乐 | Spotify、网易云音乐、QQ 音乐、Apple Music、YouTube Music、SoundCloud |
| AI | ChatGPT、Claude、Gemini、Grok、Perplexity |
| 工具 | Google、Bing、百度、GitHub、X、微博、知乎 |

实现细节：

- 普通模式：多个 URL 直接作为命令行位置参数交给内核，内核按多个标签页打开（实测 3 个 URL → 3 个标签全部加载）。
- WebRTC 禁用模式：仍以 `about:blank` 起步，注入脚本完成后再用 CDP `Page.navigate` 打开首个 URL、`Target.createTarget` 打开其余标签（实测同样全部加载）。
- 已知内核限制：`--headless=new` 不支持多 URL 目标（会报 `Multiple targets are not supported in headless mode`），
  所以多标签只在有界面模式使用；正常使用不受影响，e2e 脚本也按有界面模式跑。

---

## 三、设置页「打赏作者」

- 新增面板展示打赏二维码（图片来源 `Z:\我的图片\打赏二维码.jpg`，随包内置为 `src/assets/donation-qr.jpg`）。
- 打赏完全自愿，不影响任何功能。

---

## 四、隐私表述调整

- 侧边栏去掉「首期支持 Windows 10/11 x64」，改为 **KernoQ官网：www.kernoq.top**（点击即在浏览器中打开）。
- 设置页「关于」新增一句：环境配置、代理信息与浏览器数据都保存在本机数据目录，不会上传到任何服务器。
- README（中英）与使用说明同步更新。

---

## 五、验证

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `node scripts/selftest.mjs` | **32/32 通过**（新增预设表覆盖、URL 规整/校验/去重、多 URL 参数 3 项） |
| `node scripts/e2e-features.mjs` | 9/9 通过 |
| `node scripts/e2e-launch.mjs` | 通过 |
| `node scripts/e2e-multiurl.mjs` | **2/2 通过**（普通模式与 WebRTC 禁用模式各打开 3 个标签页） |
| 打包版冒烟 `FP_SMOKE=1` | ok=true、version=1.3.0、kernel=158.0.8127.107、resolved=bundled |

---

## 六、升级说明

- 直接覆盖安装即可；数据目录会自动迁移到 `%APPDATA%\KernoQ`，环境 / 代理 / Cookie 全部保留。
- 已创建的环境默认仍是 `about:blank`；需要多开站点时在编辑页「基础 → 启动 URL（可多选）」里点选即可。
- 由于 exe 与安装目录改名，桌面/开始菜单会创建新的「KernoQ指纹浏览器」快捷方式；旧的「指纹浏览器工作台」快捷方式可手动删除。

## 七、已知限制

1. 内核 headless 模式不支持多 URL 目标，多标签仅在正常（有界面）模式生效。
2. 预定义站点地址会随站点改版变化，可在选择器里随时用自定义地址覆盖。
3. 本版仍未做代码签名，SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」。
