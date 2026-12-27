/**
 * 「禁用 WebRTC」的实现：通过浏览器级 DevTools 协议（CDP）管道，在页面任何脚本执行之前
 * 注入拦截脚本，把 RTCPeerConnection / webkitRTCPeerConnection 换成调用即抛
 * NotSupportedError 的桩函数。
 *
 * 为什么不用内核参数：Chromium 没有真正禁用 WebRTC 的命令行开关；
 * `--disable-non-proxied-udp` 只是限制非代理 UDP（仅走代理），并不会禁用 WebRTC 本身。
 * 为什么不用扩展：fingerprint-chromium 内核忽略了 `--load-extension`（实测 158 上无效）。
 * 为什么不用 `--remote-debugging-port`：固定/随机端口都会在 127.0.0.1 上开一个调试入口，
 * 可能被页面探测；改用 `--remote-debugging-pipe`（stdio 管道），不开放任何端口。
 *
 * 协议（与 Puppeteer 的 PipeTransport 一致）：父进程写 child.stdio[3]（子进程 fd 3 的读端），
 * 从 child.stdio[4] 读（子进程 fd 4 的写端），
 * 每条消息是以 `\0` 结尾的 JSON。Node spawn 的 stdio 数组里第 i 个位置对应 fd i，
 * 所以传 ['ignore','ignore','ignore','pipe','pipe']：子进程的 stdin/stdout/stderr 保持 ignore，
 * 不会干扰 `--dump-dom` 等对 stdout 的使用。
 */
import type { ChildProcess } from 'node:child_process';

/** 注入到每个页面/iframe 的脚本（document 创建后、页面脚本执行前运行） */
export const WEBRTC_DISABLE_SCRIPT = `(() => {
  const names = ['RTCPeerConnection', 'webkitRTCPeerConnection'];
  for (const name of names) {
    try {
      const original = window[name];
      if (!original) continue;
      const stub = function () {
        throw new DOMException('WebRTC is disabled by the browser environment policy', 'NotSupportedError');
      };
      Object.defineProperty(stub, 'name', { value: name });
      Object.defineProperty(stub, 'length', { value: 0 });
      Object.defineProperty(stub, 'toString', { value: function () { return 'function ' + name + '() { [native code] }'; } });
      Object.defineProperty(window, name, { value: stub, writable: true, configurable: true, enumerable: false });
    } catch (e) {}
  }
  try {
    const md = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === 'function') {
      Object.defineProperty(md, 'getUserMedia', {
        value: function () {
          return Promise.reject(new DOMException('WebRTC is disabled by the browser environment policy', 'NotSupportedError'));
        },
        configurable: true,
        writable: true,
      });
    }
  } catch (e) {}
})();`;

interface CdpResponse {
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
  method?: string;
  params?: Record<string, unknown>;
}

export interface WebRtcGuardHandle {
  /** 是否已成功建立浏览器级自动挂载 */
  readonly ready: boolean;
  /** 已注入脚本的页面/iframe 会话数 */
  injectedCount(): number;
  /** 已注入的页面/iframe 会话 id（调试与自测用） */
  pageSessions(): string[];
  /** 首个已注入脚本的顶级页面会话（用于注入完成后导航到启动 URL） */
  primaryPageSession(): string | null;
  /** 发送一条 CDP 命令（浏览器级或指定 sessionId） */
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  /** 关闭管道并清理（内核退出时也会自动清理） */
  close(): void;
}

interface Pending {
  resolve: (msg: CdpResponse) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface ReadableLike {
  on(event: 'data', cb: (chunk: Buffer) => void): unknown;
  on(event: 'close' | 'end' | 'error', cb: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}
interface WritableLike {
  write(chunk: string): boolean;
  end?(): void;
  destroy?(): void;
  on(event: 'error', cb: (...args: unknown[]) => void): unknown;
}

/**
 * 在内核子进程上启动 WebRTC 禁用会话。
 * 调用方 spawn 时须传 stdio: ['ignore','ignore','ignore','pipe','pipe']，
 * 然后在这里传入 child，函数会取 child.stdio[3] / child.stdio[4]。
 */
export function startWebRtcGuard(child: ChildProcess, opts: { onWarn?: (msg: string) => void } = {}): WebRtcGuardHandle {
  const warn = opts.onWarn ?? (() => undefined);
  const input = child.stdio[4] as unknown as ReadableLike | null; // Chrome 写 → 我们读
  const output = child.stdio[3] as unknown as WritableLike | null; // 我们写 → Chrome 读
  const pending = new Map<number, Pending>();
  const injected = new Set<string>();
  const seen = new Set<string>();
  let nextId = 1;
  let buffer = '';
  let closed = false;
  let ready = false;
  let primaryPage: string | null = null;

  const handle: WebRtcGuardHandle = {
    get ready() {
      return ready;
    },
    injectedCount: () => injected.size,
    pageSessions: () => [...injected],
    primaryPageSession: () => primaryPage,
    send,
    close() {
      if (closed) return;
      closed = true;
      for (const [, p] of pending) {
        clearTimeout(p.timer);
        p.reject(new Error('已关闭'));
      }
      pending.clear();
      try {
        output?.end?.();
      } catch {
        /* ignore */
      }
      try {
        input?.destroy?.();
      } catch {
        /* ignore */
      }
    },
  };

  if (!input || !output) {
    warn('未提供 CDP 管道（stdio 3/4），WebRTC 禁用不可用');
    return handle;
  }

  input.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    let idx: number;
    while ((idx = buffer.indexOf('\0')) >= 0) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (!raw.trim()) continue;
      let msg: CdpResponse;
      try {
        msg = JSON.parse(raw) as CdpResponse;
      } catch {
        continue;
      }
      onMessage(msg);
    }
  });
  const onClosed = (): void => {
    closed = true;
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error('CDP 管道已关闭'));
    }
    pending.clear();
  };
  input.on('close', onClosed);
  input.on('error', onClosed);
  output.on('error', () => undefined);

  function write(msg: Record<string, unknown>): void {
    if (closed) return;
    try {
      output?.write(JSON.stringify(msg) + '\0');
    } catch {
      /* 管道关闭后写入失败可忽略 */
    }
  }

  function send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (closed) return Promise.reject(new Error('CDP 管道已关闭'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }, 15000);
      pending.set(id, {
        resolve: (m) => resolve(m.result ?? {}),
        reject,
        timer,
      });
      write(sessionId ? { id, method, params, sessionId } : { id, method, params });
    });
  }

  function onMessage(msg: CdpResponse): void {
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(`${msg.error.message} (code ${msg.error.code})`));
        else p.resolve(msg);
      }
      return;
    }
    if (msg.method === 'Target.attachedToTarget' && msg.params) {
      void onAttached(msg.params as { sessionId: string; targetInfo: { type: string; targetId: string; url?: string } });
    }
  }

  /** 新 target 自动挂上来（页面/iframe 等）：注入脚本后放行 */
  async function onAttached(p: {
    sessionId: string;
    targetInfo: { type: string; targetId: string; url?: string };
  }): Promise<void> {
    const { sessionId, targetInfo } = p;
    if (seen.has(sessionId)) return;
    seen.add(sessionId);
    const type = targetInfo.type;
    try {
      if (type === 'page' || type === 'iframe' || type === 'webview') {
        // addScriptToEvaluateOnNewDocument 依赖 Page 域，必须先启用
        await send('Page.enable', {}, sessionId).catch(() => undefined);
        await send('Runtime.enable', {}, sessionId).catch(() => undefined);
        await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId).catch(
          () => undefined,
        );
        await send('Page.addScriptToEvaluateOnNewDocument', { source: WEBRTC_DISABLE_SCRIPT }, sessionId);
        injected.add(sessionId);
      }
    } catch (err) {
      warn('注入 WebRTC 脚本失败：' + (err as Error).message);
    } finally {
      await send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => undefined);
    }
    // 放行之后再宣告页面就绪，避免调用方在内核仍暂停时立刻导航
    if (type === 'page' && !primaryPage && injected.has(sessionId)) primaryPage = sessionId;
  }

  // 浏览器级自动挂载：所有新 target 先暂停，等注入脚本后再放行
  send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    .then(() => {
      ready = true;
    })
    .catch((e) => {
      warn('Target.setAutoAttach 失败：' + (e as Error).message);
    });

  return handle;
}
