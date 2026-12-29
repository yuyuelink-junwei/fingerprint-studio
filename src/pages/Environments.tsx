import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api';
import type { Profile, ProfileListResult, SafeProxy } from '../types';
import { Badge, Empty, Field, Modal } from '../ui';
import { UrlPicker } from '../components/UrlPicker';

interface Props {
  toast: (kind: 'ok' | 'err' | 'info', text: string) => void;
  onEdit: (id: string) => void;
  onOpenSettings: () => void;
}

const OS_LABEL: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

export function Environments({ toast, onEdit, onOpenSettings }: Props) {
  const [data, setData] = useState<ProfileListResult | null>(null);
  const [proxies, setProxies] = useState<SafeProxy[]>([]);
  const [keyword, setKeyword] = useState('');
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [batchOpen, setBatchOpen] = useState(false);
  const [batch, setBatch] = useState({
    count: 5,
    prefix: '环境',
    group: '',
    startIndex: 1,
    proxyIds: [] as string[],
    startUrls: [] as string[],
  });
  const [confirmDel, setConfirmDel] = useState<Profile | null>(null);
  const [wipe, setWipe] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const keywordRef = useRef('');

  const reload = useCallback(
    async (kw?: string) => {
      try {
        const [list, px] = await Promise.all([api.profiles.list(kw ?? keywordRef.current), api.proxies.list()]);
        setData(list);
        setProxies(px);
      } catch (err) {
        toast('err', errorText(err));
      }
    },
    [toast],
  );

  useEffect(() => {
    void reload();
    const off = api.app.onLauncher((evt) => {
      if (evt.type === 'status' || evt.type === 'stopped' || evt.type === 'launched') void reload();
      if (evt.type === 'error' && evt.message) toast('err', evt.message);
    });
    return off;
  }, [reload, toast]);

  useEffect(() => {
    keywordRef.current = keyword;
    const t = setTimeout(() => void reload(keyword), 220);
    return () => clearTimeout(t);
  }, [keyword, reload]);

  const proxyName = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of proxies) map.set(p.id, p.name);
    return map;
  }, [proxies]);

  const runningSet = useMemo(
    () => new Set((data?.running ?? []).map((r) => r.profileId)),
    [data],
  );

  const filtered = useMemo(() => {
    const list = data?.profiles ?? [];
    return group ? list.filter((p) => (p.group || '') === group) : list;
  }, [data, group]);

  async function act(id: string, fn: () => Promise<void>) {
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      await fn();
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }

  async function start(p: Profile) {
    await act(p.id, async () => {
      const res = await api.profiles.start(p.id);
      if (!res.ok) {
        toast('err', res.error ?? '启动失败');
      } else {
        toast('ok', `「${p.name}」已启动`);
      }
      await reload();
    });
  }

  async function stop(p: Profile) {
    await act(p.id, async () => {
      const res = await api.profiles.stop(p.id);
      if (!res.ok) toast('err', res.error ?? '关闭失败');
      await reload();
    });
  }

  async function restart(p: Profile) {
    await act(p.id, async () => {
      const res = await api.profiles.restart(p.id);
      if (!res.ok) toast('err', res.error ?? '重启失败');
      else toast('ok', `「${p.name}」已重启`);
      await reload();
    });
  }

  async function remove() {
    if (!confirmDel) return;
    const target = confirmDel;
    setConfirmDel(null);
    await act(target.id, async () => {
      await api.profiles.delete(target.id, { wipeData: wipe });
      toast('ok', `已删除「${target.name}」${wipe ? '（含数据目录）' : ''}`);
      await reload();
    });
    setWipe(false);
  }

  async function createOne() {
    try {
      const p = await api.profiles.create({ name: `环境 ${(data?.profiles.length ?? 0) + 1}`, group });
      toast('ok', `已新建「${p.name}」，指纹已随机生成`);
      await reload();
      onEdit(p.id);
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function doBatch() {
    setBatchOpen(false);
    try {
      const made = await api.profiles.batchCreate({
        count: Math.max(1, Number(batch.count) || 1),
        prefix: batch.prefix,
        group: batch.group,
        startIndex: Math.max(1, Number(batch.startIndex) || 1),
        proxyIds: batch.proxyIds,
        startUrls: batch.startUrls,
      });
      toast('ok', `已批量新建 ${made.length} 个环境`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function exportBundle() {
    try {
      const res = await api.profiles.exportBundle();
      if (res) toast('ok', `已导出 ${res.count} 个环境配置`);
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function importBundle() {
    try {
      const res = await api.profiles.importBundle('duplicate');
      if (res) toast('ok', `导入完成：新增 ${res.imported}，跳过 ${res.skipped}`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function stopAll() {
    setBusyAll(true);
    try {
      await api.profiles.stopAll();
      toast('ok', '已关闭所有运行中的环境');
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setBusyAll(false);
    }
  }

  const missingKernel = data?.kernel.missing;

  return (
    <div>
      <div className="page-head">
        <h1>环境列表</h1>
        <span className="sub">
          {filtered.length} 个环境 · {runningSet.size} 个运行中
          {data ? ` · 存储：${data.backend === 'sqlite' ? 'SQLite' : 'JSON 降级'}` : ''}
        </span>
        <div className="spacer" />
        <button className="btn" onClick={() => void importBundle()}>
          导入配置
        </button>
        <button className="btn" onClick={() => void exportBundle()}>
          导出配置
        </button>
        <button className="btn" onClick={() => setBatchOpen(true)}>
          批量新建
        </button>
        <button className="btn primary" onClick={() => void createOne()}>
          + 新建环境
        </button>
      </div>

      {missingKernel ? (
        <div className="panel" style={{ borderColor: 'rgba(245,158,11,.4)', marginBottom: 12 }}>
          <div className="row-inline">
            <Badge kind="warn">内核未就绪</Badge>
            <span className="sub">
              还没有可用的内核 {data?.kernel.version}，环境无法启动。前往设置页安装内核，或在设置里指定自定义内核路径。
            </span>
            <div className="spacer" />
            <button className="btn" onClick={onOpenSettings}>
              去设置页
            </button>
          </div>
        </div>
      ) : null}

      <div className="toolbar">
        <input
          className="input search"
          placeholder="搜索名称 / 分组 / 种子 / 系统 / 时区"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <select className="select" style={{ width: 150 }} value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">全部分组</option>
          {data?.groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <div className="spacer" />
        <button className="btn sm" disabled={busyAll || runningSet.size === 0} onClick={() => void stopAll()}>
          全部关闭
        </button>
      </div>

      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <Empty
            icon="🗂"
            title={keyword ? '没有匹配的环境' : '还没有环境'}
            hint={keyword ? '换个关键词试试' : '新建环境会自动生成一套互相匹配的指纹，之后每次启动都保持一致'}
            action={
              <button className="btn primary" onClick={() => void createOne()}>
                + 新建第一个环境
              </button>
            }
          />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 34 }} />
                <th>名称</th>
                <th style={{ width: 110 }}>分组</th>
                <th style={{ width: 165 }}>系统指纹</th>
                <th style={{ width: 150 }}>种子 / 核心数</th>
                <th style={{ width: 130 }}>代理</th>
                <th style={{ width: 170 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const running = runningSet.has(p.id);
                const px = p.proxyId ? proxyName.get(p.proxyId) : undefined;
                return (
                  <tr key={p.id}>
                    <td>
                      <span className={'dot' + (running ? ' on' : '')} title={running ? '运行中' : '未运行'} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{p.name}</span>
                        {running ? <Badge kind="ok">运行中</Badge> : null}
                      </div>
                      {p.note ? <div className="sub ellipsis" title={p.note} style={{ fontSize: 11 }}>{p.note}</div> : null}
                    </td>
                    <td className="ellipsis">{p.group || <span className="sub">—</span>}</td>
                    <td>
                      <div>{OS_LABEL[p.os] ?? p.os} {p.osVersion}</div>
                      <div className="mono">{p.brand} {p.brandVersion}</div>
                    </td>
                    <td>
                      <div className="mono">{p.seed}</div>
                      <div className="sub" style={{ fontSize: 11 }}>{p.hardwareConcurrency} 核 · {p.timezone}</div>
                    </td>
                    <td className="ellipsis">
                      {px ? px : <Badge kind="err">直连</Badge>}
                    </td>
                    <td>
                      <div className="row-actions">
                        {running ? (
                          <>
                            <button className="btn sm danger" disabled={busy[p.id]} onClick={() => void stop(p)}>
                              关闭
                            </button>
                            <button
                              className="btn sm"
                              title="关闭后重新启动该环境窗口（保留 Cookie 与数据，重新应用 DNS / WebRTC / 代理设置）"
                              disabled={busy[p.id] || missingKernel}
                              onClick={() => void restart(p)}
                            >
                              重启
                            </button>
                          </>
                        ) : (
                          <button className="btn sm primary" disabled={busy[p.id] || missingKernel} onClick={() => void start(p)}>
                            {busy[p.id] ? '启动中…' : '启动'}
                          </button>
                        )}
                        <button className="btn sm" onClick={() => onEdit(p.id)}>
                          编辑
                        </button>
                        <button
                          className="btn sm ghost"
                          title="复制该环境（指纹保持一致）"
                          onClick={() =>
                            void act(p.id, async () => {
                              const copy = await api.profiles.duplicate(p.id);
                              toast('ok', `已复制为「${copy.name}」`);
                              await reload();
                            })
                          }
                        >
                          复制
                        </button>
                        <button className="btn sm ghost" title="删除" onClick={() => setConfirmDel(p)}>
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {batchOpen ? (
        <Modal
          title="批量新建环境"
          onClose={() => setBatchOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setBatchOpen(false)}>
                取消
              </button>
              <button className="btn primary" onClick={() => void doBatch()}>
                创建
              </button>
            </>
          }
        >
          <div className="grid-2">
            <Field label="数量" hint="最多 200 个">
              <input
                className="input"
                type="number"
                min={1}
                max={200}
                value={batch.count}
                onChange={(e) => setBatch((b) => ({ ...b, count: Number(e.target.value) }))}
              />
            </Field>
            <Field label="名称前缀">
              <input className="input" value={batch.prefix} onChange={(e) => setBatch((b) => ({ ...b, prefix: e.target.value }))} />
            </Field>
            <Field label="起始序号">
              <input
                className="input"
                type="number"
                min={1}
                value={batch.startIndex}
                onChange={(e) => setBatch((b) => ({ ...b, startIndex: Number(e.target.value) }))}
              />
            </Field>
            <Field label="分组">
              <input className="input" value={batch.group} onChange={(e) => setBatch((b) => ({ ...b, group: e.target.value }))} />
            </Field>
          </div>
          <Field label="轮换代理（可选）" hint="选中多个代理时，按顺序轮流分配给新环境">
            <select
              className="select"
              multiple
              size={Math.min(6, Math.max(2, proxies.length))}
              value={batch.proxyIds}
              onChange={(e) => {
                const picked = [...e.target.selectedOptions].map((o) => o.value);
                setBatch((b) => ({ ...b, proxyIds: picked }));
              }}
            >
              {proxies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}（{p.protocol}://{p.host}:{p.port}）
                </option>
              ))}
            </select>
          </Field>

          <div style={{ marginTop: 14 }}>
            <UrlPicker value={batch.startUrls} onChange={(next) => setBatch((b) => ({ ...b, startUrls: next }))} />
          </div>
        </Modal>
      ) : null}

      {confirmDel ? (
        <Modal
          title={`删除「${confirmDel.name}」`}
          onClose={() => setConfirmDel(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDel(null)}>
                取消
              </button>
              <button className="btn danger" onClick={() => void remove()}>
                确认删除
              </button>
            </>
          }
        >
          <p className="sub" style={{ marginTop: 0 }}>
            删除后该环境的配置会从列表中移除。若同时勾选删除数据目录，其中的 Cookie、缓存、扩展将被永久清空。
          </p>
          <label className="row-inline" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} />
            <span>同时删除数据目录（不可恢复）</span>
          </label>
        </Modal>
      ) : null}
    </div>
  );
}
