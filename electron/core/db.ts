import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * 文档型存储：每个集合（表）以 `id + payload(JSON)` 两列落在 SQLite 中。
 * 这样既能满足需求里“数据存 SQLite”的要求，也避免为配置型数据写大量迁移脚本。
 * 若运行环境缺少 node:sqlite（例如精简的 Electron 构建），自动降级为同结构的 JSON 文件存储，
 * 保证启动器永远能跑起来；降级原因会通过 store.fallbackReason 暴露给设置页。
 */

export type Collection = 'profiles' | 'proxies' | 'settings' | 'kernel_installs' | 'meta';

export interface DocStore {
  readonly kind: 'sqlite' | 'json';
  readonly file: string;
  readonly fallbackReason?: string;
  list<T>(c: Collection): T[];
  get<T>(c: Collection, id: string): T | undefined;
  put<T extends { id: string }>(c: Collection, doc: T): void;
  remove(c: Collection, id: string): boolean;
  close(): void;
}

const COLLECTIONS: Collection[] = ['profiles', 'proxies', 'settings', 'kernel_installs', 'meta'];

/* ------------------------------------------------------------------ SQLite */

class SqliteStore implements DocStore {
  readonly kind = 'sqlite' as const;

  constructor(
    readonly file: string,
    private db: any,
  ) {
    for (const c of COLLECTIONS) {
      this.db.exec(`CREATE TABLE IF NOT EXISTS "${c}" (id TEXT PRIMARY KEY, payload TEXT NOT NULL)`);
    }
  }

  list<T>(c: Collection): T[] {
    const rows = this.db.prepare(`SELECT payload FROM "${c}"`).all() as Array<{ payload: string }>;
    const out: T[] = [];
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.payload) as T);
      } catch {
        /* 跳过损坏行 */
      }
    }
    return out;
  }

  get<T>(c: Collection, id: string): T | undefined {
    const row = this.db.prepare(`SELECT payload FROM "${c}" WHERE id = ?`).get(id) as
      | { payload: string }
      | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.payload) as T;
    } catch {
      return undefined;
    }
  }

  put<T extends { id: string }>(c: Collection, doc: T): void {
    this.db
      .prepare(`INSERT INTO "${c}" (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload`)
      .run(doc.id, JSON.stringify(doc));
  }

  remove(c: Collection, id: string): boolean {
    const res = this.db.prepare(`DELETE FROM "${c}" WHERE id = ?`).run(id);
    return Number(res?.changes ?? 0) > 0;
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }
}

/* -------------------------------------------------------------------- JSON */

class JsonStore implements DocStore {
  readonly kind = 'json' as const;
  private data: Record<string, Record<string, unknown>>;
  private reason: string;

  constructor(
    readonly file: string,
    fallbackReason: string,
  ) {
    this.reason = fallbackReason;
    this.data = {};
    for (const c of COLLECTIONS) this.data[c] = {};
    if (existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, unknown>>;
        for (const c of COLLECTIONS) this.data[c] = parsed[c] ?? {};
      } catch {
        this.data = {};
        for (const c of COLLECTIONS) this.data[c] = {};
      }
    }
  }

  get fallbackReason(): string {
    return this.reason;
  }

  list<T>(c: Collection): T[] {
    return Object.values(this.data[c] ?? {}) as T[];
  }

  get<T>(c: Collection, id: string): T | undefined {
    return this.data[c]?.[id] as T | undefined;
  }

  put<T extends { id: string }>(c: Collection, doc: T): void {
    this.data[c][doc.id] = doc;
    this.flush();
  }

  remove(c: Collection, id: string): boolean {
    if (!(id in this.data[c])) return false;
    delete this.data[c][id];
    this.flush();
    return true;
  }

  private flush(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.file);
  }

  close(): void {
    /* 无需处理 */
  }
}

/* -------------------------------------------------------------------- open */

let sqliteModuleCache: any = undefined;

async function loadSqliteModule(): Promise<any> {
  if (sqliteModuleCache !== undefined) return sqliteModuleCache;
  try {
    const mod = await import('node:sqlite');
    sqliteModuleCache = mod ?? false;
  } catch {
    sqliteModuleCache = false;
  }
  return sqliteModuleCache;
}

export interface OpenStoreResult {
  store: DocStore;
  backend: 'sqlite' | 'json';
  warning?: string;
}

export async function openStore(file: string): Promise<OpenStoreResult> {
  mkdirSync(dirname(file), { recursive: true });
  const mod = await loadSqliteModule();
  if (mod && typeof mod.DatabaseSync === 'function') {
    try {
      const db = new mod.DatabaseSync(file);
      const store = new SqliteStore(file, db);
      return { store, backend: 'sqlite' };
    } catch (err) {
      const reason = `SQLite 打开失败：${(err as Error).message}`;
      return { store: new JsonStore(file.replace(/\.\w+$/, '') + '.json', reason), backend: 'json', warning: reason };
    }
  }
  const reason = '当前运行环境未提供 node:sqlite，已降级为 JSON 文件存储';
  return { store: new JsonStore(file.replace(/\.\w+$/, '') + '.json', reason), backend: 'json', warning: reason };
}
