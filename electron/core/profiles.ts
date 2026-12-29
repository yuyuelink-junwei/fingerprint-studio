import type { DocStore } from './db';
import type { ImportBundle, Profile } from './types';
import { dedupeUrls } from './url-presets';
import { uuid } from './util';

export type ImportStrategy = 'skip' | 'overwrite' | 'duplicate';

export interface ImportResult {
  imported: number;
  skipped: number;
  renamed: number;
}

/**
 * 环境仓库。所有指纹字段一经生成即写入库，重启后保持一致（文档 4.3/验收标准）。
 */
export class ProfileRepo {
  constructor(private store: DocStore) {}

  list(): Profile[] {
    return this.store
      .list<Profile>('profiles')
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  get(id: string): Profile | undefined {
    return this.store.get<Profile>('profiles', id);
  }

  save(p: Profile): Profile {
    // 兼容旧数据：新字段缺失时补默认值
    const urls = dedupeUrls(Array.isArray(p.startUrls) && p.startUrls.length ? p.startUrls : [p.startUrl]);
    const next: Profile = {
      ...p,
      webrtcMode: p.webrtcMode ?? 'proxy-only',
      dnsMode: p.dnsMode === 'doh' ? 'doh' : 'auto',
      dnsTemplate: typeof p.dnsTemplate === 'string' ? p.dnsTemplate : '',
      startUrls: urls,
      startUrl: urls[0] ?? 'about:blank',
      updatedAt: Date.now(),
    };
    this.store.put('profiles', next);
    return next;
  }

  create(p: Profile): Profile {
    return this.save(p);
  }

  remove(id: string): boolean {
    return this.store.remove('profiles', id);
  }

  duplicate(id: string, nameSuffix = '副本'): Profile | undefined {
    const src = this.get(id);
    if (!src) return undefined;
    const now = Date.now();
    const copy: Profile = {
      ...src,
      id: uuid(),
      name: uniqueName(this.list(), `${src.name} (${nameSuffix})`),
      createdAt: now,
      updatedAt: now,
      lastLaunchedAt: null,
      lastExit: undefined,
    };
    return this.create(copy);
  }

  groups(): string[] {
    const set = new Set<string>();
    for (const p of this.list()) if (p.group?.trim()) set.add(p.group.trim());
    return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  search(keyword: string): Profile[] {
    const k = keyword.trim().toLowerCase();
    if (!k) return this.list();
    return this.list().filter((p) =>
      [p.name, p.group, p.note, String(p.seed), p.os, p.brand, p.timezone, p.lang]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(k)),
    );
  }

  exportBundle(ids?: string[]): ImportBundle {
    const all = this.list();
    const picked = ids?.length ? all.filter((p) => ids.includes(p.id)) : all;
    return {
      kind: 'fingerprint-studio/profiles',
      version: 1,
      exportedAt: Date.now(),
      profiles: picked,
      // 导出不含任何代理密码
      proxies: undefined,
    };
  }

  importBundle(bundle: ImportBundle, strategy: ImportStrategy = 'duplicate'): ImportResult {
    if (!bundle || bundle.kind !== 'fingerprint-studio/profiles' || !Array.isArray(bundle.profiles)) {
      throw new Error('不是本工具导出的环境文件');
    }
    const existing = this.list();
    const byName = new Map(existing.map((p) => [p.name.trim(), p]));
    let imported = 0;
    let skipped = 0;
    let renamed = 0;
    for (const incoming of bundle.profiles) {
      if (!incoming || typeof incoming !== 'object') {
        skipped += 1;
        continue;
      }
      const hit = byName.get((incoming.name ?? '').trim());
      if (hit && strategy === 'skip') {
        skipped += 1;
        continue;
      }
      let name = incoming.name?.trim() || '未命名环境';
      if (hit && strategy === 'overwrite') {
        name = hit.name;
      } else if (hit || strategy === 'duplicate') {
        if (hit) {
          name = uniqueName(existing, `${name} (导入)`);
          renamed += 1;
        }
      }
      const now = Date.now();
      const profile: Profile = {
        ...incoming,
        id: hit && strategy === 'overwrite' ? hit.id : uuid(),
        name,
        createdAt: hit && strategy === 'overwrite' ? hit.createdAt : now,
        updatedAt: now,
        lastLaunchedAt: null,
        lastExit: undefined,
        locks: incoming.locks ?? {},
        spoofing: incoming.spoofing ?? { font: true, audio: true, canvas: true, clientrects: true, gpu: true },
        windowSize: incoming.windowSize ?? { width: 1600, height: 837 },
        note: incoming.note ?? '',
        group: incoming.group ?? '',
        extraArgs: incoming.extraArgs ?? '',
        startUrls: dedupeUrls(Array.isArray(incoming.startUrls) && incoming.startUrls.length ? incoming.startUrls : [incoming.startUrl]),
        startUrl: incoming.startUrl ?? 'about:blank',
        webrtcMode: incoming.webrtcMode ?? 'proxy-only',
        dnsMode: incoming.dnsMode === 'doh' ? 'doh' : 'auto',
        dnsTemplate: typeof incoming.dnsTemplate === 'string' ? incoming.dnsTemplate : '',
        // 代理绑定不随导出迁移，避免误用别人的代理 id
        proxyId: null,
      };
      this.create(profile);
      imported += 1;
    }
    return { imported, skipped, renamed };
  }
}

export function uniqueName(existing: Profile[], base: string): string {
  const names = new Set(existing.map((p) => p.name));
  if (!names.has(base)) return base;
  for (let i = 1; i < 1000; i++) {
    const candidate = `${base} ${i}`;
    if (!names.has(candidate)) return candidate;
  }
  return `${base} ${Date.now()}`;
}
