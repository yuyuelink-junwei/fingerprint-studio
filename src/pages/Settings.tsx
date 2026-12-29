import { useCallback, useEffect, useState } from 'react';
import { api, errorText, type ExtensionInfo } from '../api';
import type { AppInfo, AppSettings, KernelCatalogResult, KernelProgress } from '../types';
import { Badge, Field, ProgressBar } from '../ui';

/** 打赏作者页面（爱发电）——在系统浏览器中单独打开，不再内嵌二维码 */
const DONATION_URL =
  'https://ifdian.net/order/create?user_id=16c7d0eef12811f1ae3e52540083324c&remark=&affiliate_code=';

interface Props {
  toast: (kind: 'ok' | 'err' | 'info', text: string) => void;
}

export function Settings({ toast }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [catalog, setCatalog] = useState<KernelCatalogResult | null>(null);
  const [progress, setProgress] = useState<{ percent: number; message: string; phase: string } | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);

  const reload = useCallback(async () => {
    try {
      const [s, i, c, exts] = await Promise.all([
        api.settings.get(),
        api.app.info(),
        api.kernel.catalog(),
        api.app.listExtensions(),
      ]);
      setSettings(s);
      setInfo(i);
      setCatalog(c);
      setExtensions(exts);
    } catch (err) {
      toast('err', errorText(err));
    }
  }, [toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const off = api.app.onKernelProgress((p: KernelProgress) => {
      setProgress({ percent: p.percent, message: p.message ?? '', phase: p.phase });
      if (p.phase === 'done') {
        toast('ok', `内核 ${p.version} 安装完成`);
        setProgress(null);
        setInstalling(null);
        void reload();
      }
      if (p.phase === 'error') {
        setProgress(null);
        setInstalling(null);
      }
    });
    return off;
  }, [reload, toast]);

  function change(patch: Partial<AppSettings>) {
    if (!settings) return;
    setSettings({ ...settings, ...patch });
    setDirty(true);
  }

  async function save(patch?: Partial<AppSettings>) {
    if (!settings) return;
    try {
      const saved = await api.settings.save(patch ?? settings);
      setSettings(saved);
      setDirty(false);
      toast('ok', '设置已保存');
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function install(version: string) {
    setInstalling(version);
    setProgress({ percent: 0, message: '准备下载', phase: 'start' });
    try {
      await api.kernel.install(version);
      await api.kernel.applyVersion(version);
      toast('ok', `已切换到内核 ${version}`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setInstalling(null);
      setProgress(null);
    }
  }

  async function useVersion(version: string) {
    try {
      await api.kernel.applyVersion(version);
      toast('ok', `当前内核：${version}`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function removeVersion(version: string) {
    try {
      await api.kernel.remove(version);
      toast('ok', `已删除内核 ${version}`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function pickCustom() {
    try {
      const p = await api.kernel.pickCustom();
      if (p) {
        toast('ok', '已指定自定义内核');
        await reload();
      }
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function clearCustom() {
    try {
      await api.kernel.clearCustom();
      toast('ok', '已恢复使用受管内核');
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function changeDataDir() {
    try {
      const dir = await api.app.pickDirectory();
      if (!dir) return;
      const res = await api.settings.setDataDir(dir);
      if (!res.ok) {
        toast('err', res.error ?? '设置失败');
        return;
      }
      toast('info', '数据目录已记录，重启启动器后生效');
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function addExtension() {
    try {
      const dir = await api.app.pickDirectory();
      if (!dir) return;
      const res = await api.app.addExtensionDir(dir);
      if (!res.ok) {
        toast('err', res.error ?? '添加失败');
        return;
      }
      toast('ok', '已添加扩展目录（新启动或重启环境后生效）');
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function removeExtension(dir: string) {
    try {
      await api.app.removeExtensionDir(dir);
      toast('ok', '已移除扩展目录');
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  if (!settings) {
    return (
      <div className="panel">
        <div className="sub">正在载入设置…</div>
      </div>
    );
  }

  const installedOf = (version: string) => catalog?.installed.find((i) => i.version === version);

  return (
    <div>
      <div className="page-head">
        <h1>设置</h1>
        <span className="sub">内核、数据目录与运行参数</span>
        <div className="spacer" />
        <button className="btn primary" disabled={!dirty} onClick={() => void save()}>
          保存设置
        </button>
      </div>

      {/* ----------------------------------------------------------- kernel */}
      <div className="panel">
        <h2>内核（fingerprint-chromium）</h2>
        <div className="kv" style={{ marginBottom: 12 }}>
          <span className="k">当前版本</span>
          <span className="v mono">{settings.kernelVersion}</span>
          <span className="k">实际路径</span>
          <span className="v mono">{catalog?.resolved?.exePath ?? '未安装 / 未找到'}</span>
          <span className="k">来源</span>
          <span className="v">
            {catalog?.resolved?.source === 'managed'
              ? '受管安装（内部下载）'
              : catalog?.resolved?.source === 'bundled'
                ? '安装包内置'
                : catalog?.resolved?.source === 'custom'
                  ? '自定义路径'
                  : '不可用'}
          </span>
          <span className="k">内核目录</span>
          <span className="v mono">{catalog?.kernelsDir}</span>
        </div>

        {progress ? (
          <div style={{ marginBottom: 12 }}>
            <div className="sub" style={{ marginBottom: 6 }}>
              {progress.phase === 'download' ? '下载中' : progress.phase === 'verify' ? '校验中' : progress.phase === 'extract' ? '解压中' : progress.phase}
              ：{progress.message} {progress.percent ? `(${progress.percent}%)` : ''}
            </div>
            <ProgressBar percent={progress.percent} />
          </div>
        ) : null}

        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 170 }}>版本</th>
              <th style={{ width: 110 }}>状态</th>
              <th>说明</th>
              <th style={{ width: 190 }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {(catalog?.releases ?? []).map((r) => {
              const inst = installedOf(r.version);
              const current = settings.kernelVersion === r.version;
              return (
                <tr key={r.version}>
                  <td className="mono">
                    {r.version} {current ? <Badge kind="info">当前</Badge> : null}
                  </td>
                  <td>{inst ? <Badge kind="ok">已安装</Badge> : <span className="sub">未安装</span>}</td>
                  <td className="sub" style={{ fontSize: 11.5 }}>
                    {r.notes}
                    {r.sha256 ? ' · SHA-256 已锁定' : ' · 首次安装将记录 SHA-256'}
                  </td>
                  <td>
                    <div className="row-actions">
                      {inst ? (
                        <>
                          {!current ? (
                            <button className="btn sm" onClick={() => void useVersion(r.version)}>
                              使用
                            </button>
                          ) : null}
                          <button className="btn sm ghost" onClick={() => void removeVersion(r.version)}>
                            删除
                          </button>
                        </>
                      ) : (
                        <button className="btn sm primary" disabled={installing !== null} onClick={() => void install(r.version)}>
                          {installing === r.version ? '安装中…' : '下载安装'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="row-inline" style={{ marginTop: 12 }}>
          <span className="sub">
            内核下载后强制校验 SHA-256，安装失败不会留下半成品，旧版本可保留用于回退。
          </span>
          <div className="spacer" />
         {settings.customKernelPath ? (
            <>
              <span className="mono ellipsis" title={settings.customKernelPath} style={{ maxWidth: 320 }}>
                {settings.customKernelPath}
              </span>
              <button className="btn sm" onClick={() => void clearCustom()}>
                清除自定义
              </button>
            </>
          ) : (
            <button className="btn sm" onClick={() => void pickCustom()}>
              指定自定义内核 exe
            </button>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- data */}
      <div className="panel">
        <h2>数据与日志</h2>
        <div className="kv">
          <span className="k">数据目录</span>
          <span className="v mono">{info?.dataDir}</span>
          <span className="k">数据库</span>
          <span className="v mono">
            {info?.dbFile} <Badge kind={info?.dbBackend === 'sqlite' ? 'ok' : 'warn'}>{info?.dbBackend}</Badge>
          </span>
          <span className="k">日志文件</span>
          <span className="v mono">{info?.logFile}</span>
        </div>
        {info?.backendWarning ? (
          <div className="issue warn" style={{ marginTop: 10 }}>
            <span className="ico">!</span>
            <span>{info.backendWarning}</span>
          </div>
        ) : null}
        <div className="row-inline" style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => void api.app.openDataDir()}>
            打开数据目录
          </button>
          <button className="btn" onClick={() => void api.app.openLogs()}>
            打开日志文件
          </button>
          <button className="btn" onClick={() => void changeDataDir()}>
            更改数据目录
          </button>
          <button className="btn" onClick={() => void api.app.restart()}>
            重启启动器
          </button>
        </div>
        <div className="field-hint" style={{ marginTop: 8 }}>
          更改数据目录后需要重启才生效；升级安装不会覆盖这里的数据。
        </div>
      </div>

      {/* ----------------------------------------------------------- runtime */}
      <div className="panel">
        <h2>运行参数</h2>
        <div className="grid-3">
          <Field label="同时运行上限" hint="0 表示不限制">
            <input
              className="input"
              type="number"
              min={0}
              value={settings.maxRunning}
              onChange={(e) => change({ maxRunning: Number(e.target.value) })}
            />
          </Field>
          <Field label="默认启动 URL">
            <input className="input" value={settings.defaultStartUrl} onChange={(e) => change({ defaultStartUrl: e.target.value })} />
          </Field>
          <Field label="日志级别">
            <select className="select" value={settings.logLevel} onChange={(e) => change({ logLevel: e.target.value as AppSettings['logLevel'] })}>
              <option value="debug">debug（最详细）</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
            </select>
          </Field>
        </div>
        <div className="row-inline" style={{ marginTop: 12, gap: 18 }}>
          <label className="switch">
            <input type="checkbox" checked={settings.autoGeoMatch} onChange={(e) => void save({ autoGeoMatch: e.target.checked })} />
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>新建环境时按代理出口自动匹配时区/语言</span>
          </label>
        </div>
      </div>

      {/* ------------------------------------------------------- extensions */}
      <div className="panel">
        <h2>扩展程序（手动加载）</h2>
        <div className="field-hint" style={{ marginBottom: 10, lineHeight: 1.8 }}>
          内置内核基于 ungoogled Chromium：<b>Chrome 应用商店不能在线安装扩展</b>，扩展只能手动加载。
          添加解压后的扩展目录（根目录需有 <span className="mono">manifest.json</span>）后，所有环境启动时都会通过
          <span className="mono"> --load-extension </span>加载它们。
          <br />
          获取方法：在浏览器打开「Chrome 应用商店」找到扩展，用 CRX 下载/解压工具得到扩展文件夹，或直接使用扩展的源码目录。
        </div>
        <div className="row-inline" style={{ gap: 8, marginBottom: 10 }}>
          <button className="btn sm primary" onClick={() => void addExtension()}>
            添加扩展目录…
          </button>
          <span className="field-hint">已添加 {extensions.length} 个；修改后需重新启动（或重启）环境才生效</span>
        </div>
        {extensions.length === 0 ? (
          <div className="field-hint">尚未添加扩展程序。</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 220 }}>扩展名称</th>
                <th style={{ width: 90 }}>版本</th>
                <th>目录</th>
                <th style={{ width: 90 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {extensions.map((ext) => (
                <tr key={ext.dir}>
                  <td>
                    {ext.name} {ext.valid ? null : <Badge kind="err">无效</Badge>}
                  </td>
                  <td className="mono">{ext.version || '—'}</td>
                  <td className="mono" style={{ wordBreak: 'break-all', fontSize: 12 }}>
                    {ext.dir}
                  </td>
                  <td>
                    <button className="btn sm ghost" onClick={() => void removeExtension(ext.dir)}>
                      移除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ------------------------------------------------------------ about */}
      <div className="panel">
        <h2>关于</h2>
        <div className="kv">
          <span className="k">启动器版本</span>
          <span className="v">{info?.version}</span>
          <span className="k">Electron</span>
          <span className="v mono">
            Electron {info?.electron} · Chrome {info?.chrome} · Node {info?.node}
          </span>
          <span className="k">平台</span>
          <span className="v mono">
            {info?.platform} / {info?.arch}
          </span>
          <span className="k">官网</span>
          <span className="v">
            <a
              href="https://www.kernoq.top"
              title="在浏览器中打开 KernoQ 官网"
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.preventDefault();
                void api.app.openExternal('https://www.kernoq.top');
              }}
            >
              KernoQ官网：www.kernoq.top
            </a>
          </span>
        </div>
        <div className="field-hint" style={{ marginTop: 10, lineHeight: 1.8 }}>
          本项目基于 fingerprint-chromium（BSD-3-Clause）与其上游 Ungoogled Chromium 分发，二进制与源码的版权归原作者所有，
          分发时须保留版权与许可声明，详见随包附带的 THIRD-PARTY-LICENSES.md。原作者不提供技术支持。
        </div>
      </div>

      {/* ----------------------------------------------------------- donate */}
      <div className="panel">
        <h2>打赏作者</h2>
        <div className="field-hint" style={{ marginBottom: 12, lineHeight: 1.8 }}>
          如果这个工具帮你节省了时间，欢迎请作者喝杯咖啡。打赏完全自愿，不影响任何功能。
          点击下面的按钮会在系统浏览器中单独打开爱发电打赏页面。
        </div>
        <button className="btn primary" type="button" onClick={() => void api.app.openExternal(DONATION_URL)}>
          打开爱发电打赏页
        </button>
      </div>
    </div>
  );
}
