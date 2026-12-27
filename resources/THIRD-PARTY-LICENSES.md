# 第三方组件与许可清单

本目录（THIRD-PARTY-LICENSES.md）随安装包分发，用于满足各开源项目对版权与许可声明保留的要求。

## 1. 浏览器内核：fingerprint-chromium

- 项目地址：https://github.com/adryfish/fingerprint-chromium
- 上游项目：Ungoogled Chromium — https://github.com/ungoogled-software/ungoogled-chromium
- 许可：BSD-3-Clause
- 说明：本软件按原样分发其官方编译的 Windows x64 二进制（`chrome.exe` 及其依赖文件），
  未修改二进制，也未移除其版权信息。原作者声明不提供技术支持。

```
BSD 3-Clause License

Copyright (c) the fingerprint-chromium and Ungoogled Chromium contributors.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## 2. 启动器运行时与构建工具

| 组件 | 版本 | 许可 | 用途 |
| --- | --- | --- | --- |
| Electron | 45.x | MIT | 桌面运行时 |
| React / React DOM | 19.x | MIT | 渲染层 UI |
| Vite | 8.x | MIT | 渲染层构建 |
| esbuild | 0.25.x | MIT | 主进程/preload 打包 |
| electron-builder | 26.x | MIT | 安装包生成 |
| TypeScript | 5.9 | Apache-2.0 | 类型检查 |
| Node.js（内嵌 node:sqlite） | 24.x | MIT | 本地数据库 |
| Noto Sans SC（@fontsource-variable/noto-sans-sc） | 6.0.0 | SIL Open Font License 1.1 | 界面内置中文字体，保证无中文字体的机器也能正常显示 |

各组件许可全文随其 npm 包分发（`node_modules/<包名>/LICENSE`），也可在上述项目主页查阅。

Noto Sans SC 字体版权：Copyright 2014-2021 Adobe (http://www.adobe.com/)，Reserved Font Name 'Source'，
以 SIL Open Font License 1.1 授权，字体文件按 unicode-range 分片内置于渲染层资源中，未修改字形。

## 3. 数据接口

- 出口 IP 与归属地查询：`http://ip-api.com/json/`（免费版，HTTP，仅在你主动测试代理时调用，经代理出口发出）。
- 备用出口 IP 查询：`http://ifconfig.me/ip`。

以上接口只返回出口 IP 与粗略归属地，启动器不会把你环境的 Cookie、浏览记录或指纹配置发送给任何第三方。
