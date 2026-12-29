import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DocStore } from './db';
import type { Logger } from './logger';
import type { AppPaths } from './paths';
import type { ProfileRepo } from './profiles';
import type { ProxyRepo } from './proxies';
import { localeFromExit, probeExitViaProxy, type ExitInfo } from './geo';
import { buildChromiumArgs, resolveStartUrls } from './fingerprint';
import { resolveKernel } from './kernel';
import { LocalProxyForwarder } from './proxy';
import type { AppSettings } from './types';
import { profileDataDir } from './paths';
import { applyDnsToUserData, resolveDnsForLaunch } from './dns';
import { startWebRtcGuard, type WebRtcGuardHandle } from './webrtc-guard';

export interface RuntimeEntry {
  profileId: string;
  pid: number;
  startedAt: number;
  proxyPort: number;
  userDataDir: string;
  args: string[];
  exit?: ExitInfo;
}

export interface LaunchOutcome {
  ok: boolean;
  state?: RuntimeEntry;
  error?: string;
  warnings?: string[];
}

/** 扩展目录是否可用：存在、是文件夹，且根目录有 manifest.json */
export function isValidExtensionDir(dir: string): boolean {
  try {
    if (!dir || !dir.trim()) return false;
    if (!existsSync(dir)) return false;
    if (!existsSync(join(dir, 'manifest.json'))) return false;
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { name?: string; version?: string };
    return typeof m.name === 'string' && m.name.length > 0;
  } catch {
    return false;
  }
}

/** 启动时只传有效目录（目录被删/改坏时忽略，不影响启动） */
export function validExtensionDirs(list: string[] | undefined): string[] {
  const out: string[] = [];
  for (const d of list ?? []) {
    const t = (d ?? '').trim();
    if (t && isValidExtensionDir(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

/** 读取扩展名称/版本（用于界面展示）；读取失败返回 null */
export function readExtensionInfo(dir: string): { dir: string; name: string; version: string } | null {
  try {
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { name?: string; version?: string };
    if (typeof m.name !== 'string' || !m.name) return null;
    return { dir, name: m.name, version: typeof m.version === 'string' ? m.version : '' };
  } catch {
    return null;
  }
}

export type LauncherEvent =
  | { type: 'status'; profileId: string; running: boolean; pid?: number }
  | { type: 'launched'; profileId: string; state: RuntimeEntry }
  | { type: 'stopped'; profileId: string; code: number | null }
  | { type: 'error'; profileId: string; message: string };

interface Live {
  entry: RuntimeEntry;
  child: ChildProcess;
  forwarder?: LocalProxyForwarder;
  guard?: WebRtcGuardHandle;
  /** 启动流程主动终止（如 WebRTC 注入失败）时不再额外弹“异常退出” */
  suppressExitError?: boolean;
  stderrTail: string[];
}

/**
 * 启动管理器。
 * 关键约束（文档 4.1/5）：
 *  - 每个环境独立 user-data-dir；
 *  - 同一环境禁止重复启动；
 *  - 代理连不通时阻止启动，不回退直连。
 */
export class Launcher {
  private live = new Map<string, Live>();

  constructor(
    private deps: {
      paths: AppPaths;
      store: DocStore;
      log: Logger;
      settings: () => AppSettings;
      profiles: ProfileRepo;
      proxies: ProxyRepo;
      emit: (evt: LauncherEvent) => void;
    },
  ) {}

  list(): RuntimeEntry[] {
    return [...this.live.values()].map((l) => ({ ...l.entry }));
  }

  isRunning(profileId: string): boolean {
    return this.live.has(profileId);
  }

  get(profileId: string): RuntimeEntry | undefined {
    const l = this.live.get(profileId);
    return l ? { ...l.entry } : undefined;
  }

  async start(profileId: string): Promise<LaunchOutcome> {
    const { log, emit } = this.deps;
    if (this.live.has(profileId)) {
      return { ok: false, error: '该环境已在运行，禁止重复启动' };
    }
    const profile = this.deps.profiles.get(profileId);
    if (!profile) return { ok: false, error: '环境不存在，可能已被删除' };

    const settings = this.deps.settings();
    if (settings.maxRunning > 0 && this.live.size >= settings.maxRunning) {
      return { ok: false, error: `已达到同时运行上限（${settings.maxRunning} 个），请先关闭其他环境` };
    }

    const kernel = resolveKernel(this.deps.paths, this.deps.store, settings);
    if (!kernel) {
      return {
        ok: false,
        error: `未找到内核 ${settings.kernelVersion}。请先在“设置 → 内核”里下载安装，或指定自定义内核路径`,
      };
    }

    // ---- 代理：先建立转发并验证出口，失败即阻止启动 ----
    let forwarder: LocalProxyForwarder | undefined;
    let proxyPort = 0;
    let exit: ExitInfo | undefined;
    if (profile.proxyId) {
      const cfg = this.deps.proxies.get(profile.proxyId);
      if (!cfg) {
        return { ok: false, error: '绑定的代理不存在，请重新选择代理' };
      }
      const upstream = await this.deps.proxies.upstream(cfg);
      forwarder = new LocalProxyForwarder(upstream, { log });
      try {
        proxyPort = await forwarder.listen();
        exit = await probeExitViaProxy(proxyPort);
        log.info('代理出口验证通过', { profile: profile.name, ip: exit.ip, country: exit.countryCode });
      } catch (err) {
        const message = (err as Error).message;
        forwarder.close();
        log.error('代理出口验证失败，已阻止启动', { profile: profile.name, error: message });
        this.deps.proxies.setLastTest(cfg.id, { at: Date.now(), ok: false, error: message });
        return { ok: false, error: `代理连接失败，已阻止启动（不会回退直连）：${message}` };
      }
    }

    // ---- 组装参数并启动 ----
    const userDataDir = profileDataDir(this.deps.paths, profile.id);
    mkdirSync(userDataDir, { recursive: true });
    // DNS：在拉起内核前写入该环境用户数据目录的 Local State。
    // auto（默认）会先探测系统 DNS 是否被 fake-ip / 透明代理接管：是则自动改用 DoH，
    // 否则沿用系统 DNS。fake-ip 会让浏览器的域名查询根本不出网，检测站读到 resolver_count=0。
    const warnings: string[] = [];
    try {
      const dns = await resolveDnsForLaunch(profile);
      applyDnsToUserData(userDataDir, dns.mode, dns.template);
      if (dns.note) {
        warnings.push(dns.note);
        log.warn('DNS：' + dns.note, { profile: profile.name });
      } else {
        log.info('DNS 配置', { profile: profile.name, mode: dns.mode, template: dns.template || '(系统默认)' });
      }
    } catch (err) {
      forwarder?.close();
      return { ok: false, error: `写入 DNS 配置失败：${(err as Error).message}` };
    }
    const args = buildChromiumArgs(profile, kernel.release ?? {
      version: kernel.version,
      major: parseInt(kernel.version.split('.')[0], 10) || 0,
      url: '',
      fileName: '',
      supportsGpuVendorArgs: false,
      supportsDisableSpoofing: true,
    }, {
      proxyPort: profile.proxyId ? proxyPort : null,
      userDataDir,
      extensionDirs: validExtensionDirs(settings.extensionDirs),
    });

    // WebRTC 禁用需要 stdio 管道（fd 3/4）承载 CDP 通信；其余模式保持精简的 stdout/stderr 管道
    const webrtcDisabled = profile.webrtcMode === 'disabled';
    let child: ChildProcess;
    try {
      child = spawn(kernel.exePath, args, {
        cwd: dirname(kernel.exePath),
        stdio: webrtcDisabled ? ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
        detached: false,
      });
    } catch (err) {
      forwarder?.close();
      return { ok: false, error: `内核启动失败：${(err as Error).message}` };
    }

    const entry: RuntimeEntry = {
      profileId: profile.id,
      pid: child.pid ?? 0,
      startedAt: Date.now(),
      proxyPort,
      userDataDir,
      args,
      exit,
    };

    const live: Live = { entry, child, forwarder, stderrTail: [] };
    this.live.set(profile.id, live);

    if (webrtcDisabled) {
      live.guard = startWebRtcGuard(child, {
        onWarn: (msg) => log.warn('WebRTC 禁用：' + msg, { profile: profile.name }),
      });
      const ready = await waitFor(() => Boolean(live.guard?.ready && live.guard?.primaryPageSession()), 6000);
      if (!ready) {
        log.error('WebRTC 禁用注入初始化失败，已阻止启动', { profile: profile.name });
        live.suppressExitError = true;
        await runTaskkill(entry.pid, true);
        this.cleanup(profile.id, null);
        return { ok: false, error: 'WebRTC 禁用初始化失败：内核未响应调试管道，请确认内核版本不低于 144' };
      }
      // 首屏以 about:blank 启动，脚本注入完成后再导航到用户配置的启动 URL；
      // 多个 URL 时：第一个复用当前标签页，其余用 Target.createTarget 依次新开标签。
      const startUrls = resolveStartUrls(profile).filter((u) => u && u !== 'about:blank');
      const pageSession = live.guard.primaryPageSession();
      if (startUrls.length && pageSession) {
        const [first, ...rest] = startUrls;
        const firstUrl = /^[a-z][a-z0-9+.-]*:/i.test(first) ? first : `https://${first}`;
        live.guard.send('Page.navigate', { url: firstUrl }, pageSession).catch((err) => {
          log.warn('WebRTC 禁用：导航到启动 URL 失败', { profile: profile.name, url: firstUrl, error: (err as Error).message });
        });
        for (const u of rest) {
          const url = /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
          live.guard.send('Target.createTarget', { url }).catch((err) => {
            log.warn('WebRTC 禁用：新开标签失败', { profile: profile.name, url, error: (err as Error).message });
          });
        }
      }
    }

    child.stdout?.on('data', (d: Buffer) => {
      for (const line of d.toString('utf8').split(/\r?\n/).filter(Boolean)) log.debug('[chromium] ' + line);
    });
    child.stderr?.on('data', (d: Buffer) => {
      const lines = d.toString('utf8').split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        log.debug('[chromium:err] ' + line);
        live.stderrTail.push(line);
        if (live.stderrTail.length > 60) live.stderrTail.shift();
      }
    });

    child.on('error', (err) => {
      log.error('内核进程错误', { profile: profile.name, error: err.message });
      this.cleanup(profile.id, null);
      emit({ type: 'error', profileId: profile.id, message: `内核进程错误：${err.message}` });
    });

    child.on('exit', (code) => {
      const lifetime = Date.now() - entry.startedAt;
      log.info('环境已退出', { profile: profile.name, code, lifetimeMs: lifetime });
      if (code !== 0 && lifetime < 8000 && !live.suppressExitError) {
        const tail = live.stderrTail.slice(-6).join(' | ');
        emit({
          type: 'error',
          profileId: profile.id,
          message: `环境启动后异常退出（退出码 ${code}）${tail ? '：' + tail : ''}`,
        });
      }
      this.cleanup(profile.id, code);
    });

    // 记录启动时间与出口信息
    const updated = this.deps.profiles.get(profile.id);
    if (updated) {
      this.deps.profiles.save({
        ...updated,
        lastLaunchedAt: entry.startedAt,
        lastExit: exit
          ? { ip: exit.ip, country: exit.country, timezone: exit.timezone || profile.timezone, at: entry.startedAt }
          : updated.lastExit,
      });
    }

    // 自动按出口匹配时区语言（仅在未锁定且开启 geoMatch 时）
    if (exit && profile.geoMatch && updated) {
      const loc = localeFromExit(exit);
      if (loc) {
        const next = { ...updated };
        if (!next.locks?.timezone) next.timezone = loc.timezones[0];
        if (!next.locks?.lang) next.lang = loc.lang;
        if (!next.locks?.acceptLang) next.acceptLang = loc.acceptLang;
        this.deps.profiles.save(next);
        log.info('已按代理出口匹配时区与语言', { profile: profile.name, timezone: next.timezone, lang: next.lang });
      }
    }

    emit({ type: 'status', profileId: profile.id, running: true, pid: entry.pid });
    emit({ type: 'launched', profileId: profile.id, state: entry });
    log.info('环境已启动', { profile: profile.name, pid: entry.pid, proxyPort, kernel: kernel.version, source: kernel.source });
    return { ok: true, state: entry, warnings };
  }

  async stop(profileId: string): Promise<{ ok: boolean; error?: string }> {
    const live = this.live.get(profileId);
    if (!live) return { ok: false, error: '该环境没有在运行' };
    const pid = live.entry.pid;
    if (!pid) {
      this.cleanup(profileId, null);
      return { ok: true };
    }
    // 先温和关闭（taskkill 不带 /F 会向窗口发 WM_CLOSE，便于保存会话），再强制结束进程树
    await runTaskkill(pid, false);
    const gone = await waitFor(async () => !this.live.has(profileId), 4000);
    if (!gone) await runTaskkill(pid, true);
    return { ok: true };
  }

  async stopAll(): Promise<void> {
    const ids = [...this.live.keys()];
    await Promise.all(ids.map((id) => this.stop(id)));
  }

  /**
   * 重启环境：运行中则先关闭（温和关闭 → 超时强杀 → 等进程清理完）再重新拉起；
   * 未运行则直接启动。
   */
  async restart(profileId: string): Promise<LaunchOutcome> {
    if (this.live.has(profileId)) {
      const closed = await this.stop(profileId);
      if (!closed.ok) return { ok: false, error: closed.error ?? '关闭失败，无法重启' };
      const gone = await waitFor(() => !this.live.has(profileId), 6000);
      if (!gone) return { ok: false, error: '旧进程尚未完全退出，请稍后重试' };
      this.deps.log.info('环境重启：旧进程已退出，准备重新启动', { profileId });
    }
    return this.start(profileId);
  }

  private cleanup(profileId: string, code: number | null): void {
    const live = this.live.get(profileId);
    if (!live) return;
    live.forwarder?.close();
    live.guard?.close();
    this.live.delete(profileId);
    this.deps.emit({ type: 'status', profileId, running: false });
    this.deps.emit({ type: 'stopped', profileId, code });
  }
}

async function runTaskkill(pid: number, force: boolean): Promise<void> {
  const args = force ? ['/PID', String(pid), '/T', '/F'] : ['/PID', String(pid), '/T'];
  try {
    await new Promise<void>((resolve) => {
      execFile('taskkill', args, { windowsHide: true }, () => resolve());
    });
  } catch {
    /* 进程可能已退出 */
  }
}

async function waitFor(predicate: () => Promise<boolean> | boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}
