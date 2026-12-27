import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { redact } from './util';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MAX_LOG_BYTES = 4 * 1024 * 1024;

let logDir = '';
let logFile = '';
let level: LogLevel = 'info';

export function initLogger(dir: string, lv: LogLevel = 'info'): void {
  logDir = dir;
  mkdirSync(dir, { recursive: true });
  logFile = join(dir, 'app.log');
  level = lv;
  rotateIfNeeded();
}

export function setLogLevel(lv: LogLevel): void {
  level = lv;
}

export function currentLogFile(): string {
  return logFile;
}

function rotateIfNeeded(): void {
  try {
    if (statSync(logFile).size > MAX_LOG_BYTES) {
      renameSync(logFile, join(logDir, 'app.1.log'));
    }
  } catch {
    /* 文件不存在，忽略 */
  }
}

function write(lv: LogLevel, scope: string, msg: string, extra?: unknown): void {
  if (LEVEL_ORDER[lv] < LEVEL_ORDER[level]) return;
  const line =
    `[${new Date().toISOString()}] [${lv.toUpperCase()}] [${scope}] ` +
    redact(msg) +
    (extra === undefined ? '' : ' ' + redact(safeJson(extra)));
  // 控制台输出便于开发调试，文件输出用于现场排查
  if (lv === 'error') console.error(line);
  else if (lv === 'warn') console.warn(line);
  else console.log(line);
  if (!logFile) return;
  try {
    rotateIfNeeded();
    appendFileSync(logFile, line + '\n', 'utf8');
  } catch {
    /* 写日志失败不影响主流程 */
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return '[unserializable]';
  }
}

export function createLogger(scope: string) {
  return {
    debug: (msg: string, extra?: unknown) => write('debug', scope, msg, extra),
    info: (msg: string, extra?: unknown) => write('info', scope, msg, extra),
    warn: (msg: string, extra?: unknown) => write('warn', scope, msg, extra),
    error: (msg: string, extra?: unknown) => write('error', scope, msg, extra),
  };
}

export type Logger = ReturnType<typeof createLogger>;
