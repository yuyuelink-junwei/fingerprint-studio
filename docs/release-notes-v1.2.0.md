# 指纹浏览器工作台 v1.2.0

> 发布日期：2026-12-28
> 安装包：`FingerprintStudio-Setup-1.2.0-x64.exe`（内置内核 158.0.8127.107）
> 免安装：`FingerprintStudio-1.2.0-x64-portable.zip`

本版针对指纹检测站给出的两条「致命」结论做了修复：**UA 版本与启发式检测版本差 7 个大版本**、**DNS 查询完全没出网（DNS 黑洞 / VPN fake-ip）**。

---

## 一、修复：UA 版本 ↔ 启发式检测版本（major_diff = 7）

### 现象

检测站报：

```
ua_browser=chrome · ua_version=158.0.0.0 · ua_version_for_engine=158.0.0.0
engine_version=151 · engine_version_min=149 · engine_version_max=151
major_diff=7  → 致命
```

原因：内置内核 158.0.8127.107 的真实大版本比检测站的 JS 特性探针表新。探针表最高只覆盖到 Chrome 151，
于是它推断“引擎是 151”，而 UA 里写着 158 → 判定为“anti-detect 浏览器追新跑分”。

### 修复方式

默认把浏览器**声明的版本**对齐到探针可识别的上限 151，内核真实特性仍是 158：

| 位置 | 值 |
| --- | --- |
| `--fingerprint-brand-version` | `151.0.0.0` |
| `--user-agent`（新增） | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36` |
| `navigator.userAgent` / `appVersion` | 151.0.0.0 |
| `userAgentData.brands` | `Google Chrome/151`、`Chromium/151` |
| `userAgentData.fullVersionList` / `uaFullVersion` | 151.0.0.0 |
| `Sec-CH-UA` 请求头 | `"Google Chrome";v="151", "Chromium";v="151"` |
| `userAgentData.platformVersion` | 跟随「系统版本」（如 `10.0.19045`） |

为什么必须同时加 `--user-agent`：内核生成 UA 字符串时，`Chrome/<版本>` 令牌固定取**内核**大版本，
`--fingerprint-brand-version` 只作用于 Client Hints。只改前者会变成「UA 158 / Client Hints 151」的另一种矛盾。
启动器现在会在品牌版本低于内核大版本时自动拼装完整 UA 覆盖，两侧一致。

### 想跟随内核？

编辑页「品牌版本」填回内核版本（如 `158.0.8127.107`）即可，此时不再注入 `--user-agent`。
填**高于**内核大版本的号会直接报错（不能声明比引擎更新的版本）。

---

## 二、修复：DNS 黑洞（VPN fake-ip）——resolver_count = 0

### 现象

检测站报：

```
DNS 查询完全没出网，通常是 VPN / anti-detect 客户端用 fake-ip 或透明代理拦截
实测值：resolver_count=0  → 致命
```

原因：本机/所在网络的系统 DNS 被 VPN 或透明代理以 **fake-ip** 接管——连不存在的域名都会被解析成
`198.18.x.x`，浏览器的域名查询根本没有出网，检测站的权威 DNS 自然一条查询都收不到。

### 修复方式

DNS 解析默认模式改为「**自动**」：

1. 启动前解析一个**绝不可能存在**的随机子域（`fp-<随机>.example.com`）；
2. 正常 DNS 返回 NXDOMAIN；fake-ip 会立刻返回一个地址（典型 `198.18.0.0/15`）；
3. 一旦判定为 fake-ip，自动改用 **DoH**（默认 `https://dns.alidns.com/dns-query`），
   把 `dns_over_https.mode=secure` 写入该环境 `Local State` —— DNS 查询真正经 HTTPS 发到公共解析器，
   检测站就能观测到解析器。

实测（fake-ip 网络）：`localtest.me`（真实 DNS 解析到 127.0.0.1）在自动 DoH 模式下能命中本机服务，
在 `mode=off`（系统 DNS）下失败——说明查询确实绕开了 fake-ip。

仍可手动选择「自定义 DNS（DoH）」并指定阿里 / 腾讯 DNSPod / 360 / Google / Cloudflare / OpenDNS / AdGuard，
模板非法会自动回退到默认模板并给出提示。

---

## 三、其它变更

- 升级迁移：旧环境里「品牌版本 = 内核版本」的默认值会按需重写为对齐版本（幂等，已手动改过的不动）。
- 内核大版本高于探针上限时，新建环境默认品牌固定为 **Chrome**：只有 Chrome 品牌能让 UA 字符串与
  UA-CH 里的 `Chromium` 版本一起降版；Edge / Opera / Vivaldi 的 UA-CH 中 Chromium 版本仍跟随内核，
  强行降版反而会制造新的不一致（选择这些品牌时编辑页会给出提示）。
- 编辑页「参数预览」新增 `--user-agent` 一行，并标注「UA / Client Hints 声明版本（对齐启发式检测上限 151，内核仍是 158）」。

---

## 四、验证

| 检查 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `node scripts/selftest.mjs` | **29/29 通过**（新增 UA 对齐、`--user-agent` 覆盖、迁移、DNS 自动 DoH 判定 4 项） |
| `node scripts/e2e-features.mjs` | 9/9 通过（WebRTC 禁用注入、DoH 落盘、重启） |
| `node scripts/e2e-launch.mjs` | 通过（真实拉起内核、独立数据目录、状态归零） |
| 真实内核实测 UA | `navigator.userAgent` / `appVersion` = Chrome/151.0.0.0；brands / fullVersionList / uaFullVersion 全为 151.0.0.0 |
| 真实内核实测请求头 | `Sec-CH-UA: "Google Chrome";v="151", "Chromium";v="151"` |
| 真实内核实测 DNS | 自动判定 fake-ip → 写入 `mode=secure` + AliDNS → `localtest.me` 解析命中本机服务 |

---

## 五、升级说明

- 直接覆盖安装即可，`%APPDATA%\FingerprintStudio` 下的环境、代理、Cookie 全部保留。
- 已创建的环境**无需重建**：启动时会自动按新默认值对齐 UA 版本，并在必要时切换到 DoH。
- 如果之前手动锁定过「品牌版本」并填了 158，需要自行改成 151（或解锁后重随），否则仍会声明 158。

## 六、已知限制

1. UA 声明版本对齐到 151 是“跟随检测探针覆盖范围”的折中；等检测站探针追上新内核，可把品牌版本改回内核版本。
2. Edge / Opera / Vivaldi 品牌的 UA-CH 中 `Chromium` 版本由内核固定为内核大版本，无法降版；需要完整对齐请用 Chrome 品牌。
3. 已绑定代理时域名通常由代理端解析，DoH 只作用于未经代理的解析路径。
4. 本版仍未做代码签名，SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」。
