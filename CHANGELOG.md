# Changelog

All notable changes to this project are documented here.
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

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
