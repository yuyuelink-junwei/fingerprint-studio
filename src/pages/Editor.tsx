import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api';
import type { Issue, KernelCatalogResult, MetaResult, PreviewResult, Profile, ProfileField, ProxyTestResult, SafeProxy } from '../types';
import { Badge, Field, ProgressBar } from '../ui';
import { DEFAULT_DOH_TEMPLATE, DOH_PRESETS } from '../../electron/core/dns-templates';
import { UA_VERSION_CEILING } from '../../electron/core/fingerprint';
import { UrlPicker } from '../components/UrlPicker';

interface Props {
  id: string;
  meta: MetaResult | null;
  toast: (kind: 'ok' | 'err' | 'info', text: string) => void;
  onBack: () => void;
}

type Tab = 'basic' | 'network' | 'fingerprint';

const OS_LABEL: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
const SPOOF_LABELS: Array<{ key: 'font' | 'audio' | 'canvas' | 'clientrects' | 'gpu'; label: string; hint: string }> = [
  { key: 'font', label: '字体', hint: '字体列表与度量伪装' },
  { key: 'audio', label: '音频', hint: 'AudioContext 指纹伪装' },
  { key: 'canvas', label: 'Canvas', hint: 'Canvas 图像与文本噪声' },
  { key: 'clientrects', label: 'ClientRects', hint: '文本布局盒子伪装' },
  { key: 'gpu', label: 'GPU / WebGL', hint: 'GPU 厂商与型号伪装' },
];

export function Editor({ id, meta, toast, onBack }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [proxies, setProxies] = useState<SafeProxy[]>([]);
  const [catalog, setCatalog] = useState<KernelCatalogResult | null>(null);
  const [tab, setTab] = useState<Tab>('basic');
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<ProxyTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [installing, setInstalling] = useState<{ percent: number; message: string; phase: string } | null>(null);

  const pending = useRef(new Map<string, unknown>());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshPreview = useCallback(
    (delay = 150) => {
      if (previewTimer.current) clearTimeout(previewTimer.current);
      previewTimer.current = setTimeout(async () => {
        try {
          const res = await api.profiles.preview(id);
          setPreview(res);
        } catch {
          /* 预览失败不打断编辑 */
        }
      }, delay);
    },
    [id],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [p, px, cat] = await Promise.all([api.profiles.get(id), api.proxies.list(), api.kernel.catalog()]);
        if (!alive) return;
        setProfile(p);
        setProxies(px);
        setCatalog(cat);
        refreshPreview(0);
      } catch (err) {
        toast('err', errorText(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, toast, refreshPreview]);

  useEffect(() => {
    const off = api.app.onKernelProgress((p) => {
      setInstalling({ percent: p.percent, message: p.message ?? '', phase: p.phase });
      if (p.phase === 'done' || p.phase === 'error') {
        setTimeout(() => setInstalling(null), 800);
        void api.kernel.catalog().then(setCatalog).catch(() => undefined);
      }
    });
    return off;
  }, []);

  const kernelRelease = useMemo(() => {
    if (!catalog) return null;
    return catalog.releases.find((r) => r.version === catalog.current) ?? catalog.releases[0] ?? null;
  }, [catalog]);

  const flush = useCallback(async () => {
    if (pending.current.size === 0 || !profile) return;
    const batch = [...pending.current.entries()];
    pending.current.clear();
    let latest = profile;
    for (const [key, value] of batch) {
      try {
        const res = await api.profiles.update(id, { [key]: value } as Partial<Profile>);
        latest = res.profile;
        setProfile(res.profile);
        setIssues(res.issues);
      } catch (err) {
        toast('err', errorText(err));
      }
    }
    if (latest) refreshPreview(400);
  }, [id, profile, toast, refreshPreview]);

  function patch(key: keyof Profile, value: unknown, immediate = false) {
    if (!profile) return;
    setProfile({ ...profile, [key]: value } as Profile);
    pending.current.set(key as string, value);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const delay = immediate ? 0 : 420;
    saveTimer.current = setTimeout(() => void flush(), delay);
  }

  async function lock(field: string, locked: boolean) {
    try {
      const p = await api.profiles.setLock(id, field, !locked);
      setProfile(p);
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  async function reroll(fields?: ProfileField[]) {
    setBusy(true);
    try {
      const res = await api.profiles.randomize(id, fields ? { fields } : undefined);
      setProfile(res.profile);
      setIssues(res.issues);
      refreshPreview(120);
      if (!fields) toast('ok', '已重新随机（锁定项已保留）');
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runProxyTest() {
    if (!profile?.proxyId) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.proxies.test(profile.proxyId);
      setTestResult(res);
      if (res.ok) toast('ok', `代理可用：出口 ${res.ip}${res.country ? ' · ' + res.country : ''} · ${res.latencyMs}ms`);
      else toast('err', `代理不可用：${res.error ?? '未知原因'}`);
      setProxies(await api.proxies.list());
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setTesting(false);
    }
  }

  const osTemplate = useMemo(() => {
    if (!meta || !profile) return null;
    return meta.osTemplates.find((t) => t.os === profile.os) ?? null;
  }, [meta, profile]);

  if (!profile) {
    return (
      <div className="panel">
        <div className="sub">正在载入环境…</div>
      </div>
    );
  }

  const locks = profile.locks ?? {};
  const errorCount = issues.filter((i) => i.level === 'error').length;
  const warnCount = issues.filter((i) => i.level === 'warn').length;

  return (
    <div>
      <div className="page-head">
        <button className="btn ghost" onClick={onBack}>
          ← 返回
        </button>
        <h1>{profile.name}</h1>
        <span className="sub mono">种子 {profile.seed}</span>
        {errorCount ? <Badge kind="err">{errorCount} 个矛盾</Badge> : null}
        {warnCount ? <Badge kind="warn">{warnCount} 个提示</Badge> : null}
        <div className="spacer" />
        <button className="btn" disabled={busy} onClick={() => void reroll()}>
          全部重新随机
        </button>
      </div>

      {installing ? (
        <div className="panel" style={{ marginBottom: 12 }}>
          <div className="sub" style={{ marginBottom: 6 }}>
            内核安装：{installing.message}（{installing.phase}）
          </div>
          <ProgressBar percent={installing.percent} />
        </div>
      ) : null}

      <div className="editor">
        <div>
          <div className="tabs">
            <button className={'tab' + (tab === 'basic' ? ' active' : '')} onClick={() => setTab('basic')}>
              基础
            </button>
            <button className={'tab' + (tab === 'network' ? ' active' : '')} onClick={() => setTab('network')}>
              网络
            </button>
            <button className={'tab' + (tab === 'fingerprint' ? ' active' : '')} onClick={() => setTab('fingerprint')}>
              指纹
            </button>
          </div>

          {tab === 'basic' ? (
            <div className="panel">
              <div className="grid-2">
                <Field label="环境名称">
                  <input className="input" value={profile.name} onChange={(e) => patch('name', e.target.value)} />
                </Field>
                <Field label="分组" hint="用于列表筛选，留空表示未分组">
                  <input className="input" list="group-list" value={profile.group} onChange={(e) => patch('group', e.target.value)} />
                  <datalist id="group-list">
                    {[...new Set((profile.group ? [profile.group] : []))].map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </Field>
              </div>
              <Field label="备注" hint="仅本地保存，不影响指纹">
                <textarea className="textarea" value={profile.note} onChange={(e) => patch('note', e.target.value)} />
              </Field>

              <div style={{ marginTop: 14 }}>
                <UrlPicker
                  value={profile.startUrls ?? (profile.startUrl ? [profile.startUrl] : [])}
                  onChange={(next) => {
                    // startUrl 是兼容字段，始终镜像第一项
                    patch('startUrls', next, true);
                    patch('startUrl', next[0] ?? '', true);
                  }}
                />
              </div>

              <div className="grid-3" style={{ marginTop: 12 }}>
                <Field label="窗口宽度" hint="窗口尺寸，不是屏幕分辨率伪装">
                  <input
                    className="input"
                    type="number"
                    value={profile.windowSize.width}
                    onChange={(e) => patch('windowSize', { ...profile.windowSize, width: Number(e.target.value) }, true)}
                  />
                </Field>
                <Field label="窗口高度">
                  <input
                    className="input"
                    type="number"
                    value={profile.windowSize.height}
                    onChange={(e) => patch('windowSize', { ...profile.windowSize, height: Number(e.target.value) }, true)}
                  />
                </Field>
              </div>
              <Field label="附加命令行参数" hint="每行一个；不带 -- 会自动补上。仅高级用户使用，写错可能导致内核拒绝启动">
                <textarea
                  className="textarea"
                  value={profile.extraArgs}
                  placeholder="--disable-features=Something"
                  onChange={(e) => patch('extraArgs', e.target.value)}
                />
              </Field>
            </div>
          ) : null}

          {tab === 'network' ? (
            <div className="panel">
              <div className="grid-2">
                <Field label="代理" hint="内核不支持带账号密码的代理，认证由启动器本地转发层注入">
                  <select
                    className="select"
                    value={profile.proxyId ?? ''}
                    onChange={(e) => patch('proxyId', e.target.value || null, true)}
                  >
                    <option value="">不使用代理（直连，会暴露本机 IP）</option>
                    {proxies.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}（{p.protocol}://{p.host}:{p.port}）
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="WebRTC 策略"
                  hint="仅走代理：禁止非代理 UDP；禁用：启动时注入脚本，使 RTCPeerConnection 调用即失败"
                >
                  <select
                    className="select"
                    value={profile.webrtcMode}
                    onChange={(e) => patch('webrtcMode', e.target.value, true)}
                  >
                    <option value="proxy-only">仅走代理（--disable-non-proxied-udp）</option>
                    <option value="disabled">禁用 WebRTC（屏蔽 RTCPeerConnection）</option>
                    <option value="default">内核默认</option>
                  </select>
                </Field>
              </div>

              <div className="grid-2" style={{ marginTop: 14 }}>
                <Field
                  label="DNS 解析"
                  hint="自定义 DNS 通过安全 DNS（DNS-over-HTTPS）实现：写入该环境用户数据目录的 Local State，不修改系统 DNS 或 hosts"
                >
                  <select
                    className="select"
                    value={profile.dnsMode ?? 'system'}
                    onChange={(e) => patch('dnsMode', e.target.value, true)}
                  >
                    <option value="system">系统 / 内核默认</option>
                    <option value="doh">自定义 DNS（DoH）</option>
                  </select>
                </Field>
                {(profile.dnsMode ?? 'system') === 'doh' ? (
                  <Field label="DoH 模板地址" hint="必须是 https:// 开头的 DNS-over-HTTPS 地址；可从下拉预设中选择或自行填写">
                    <input
                      className="input mono"
                      list="doh-preset-list"
                      placeholder="https://dns.alidns.com/dns-query"
                      value={profile.dnsTemplate ?? ''}
                      onChange={(e) => patch('dnsTemplate', e.target.value)}
                    />
                    <datalist id="doh-preset-list">
                      {DOH_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.template}>
                          {preset.label}
                        </option>
                      ))}
                    </datalist>
                  </Field>
                ) : null}
              </div>
              {(profile.dnsMode ?? 'system') === 'doh' ? (
                <div className="row-inline" style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
                  {DOH_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="btn sm ghost"
                      title={preset.template}
                      onClick={() => patch('dnsTemplate', preset.template, true)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="row-inline" style={{ marginTop: 14, gap: 10 }}>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={profile.geoMatch}
                    onChange={(e) => patch('geoMatch', e.target.checked, true)}
                  />
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>按代理出口 IP 自动匹配时区与语言</span>
                </label>
                <div className="spacer" />
                <button className="btn sm" disabled={!profile.proxyId || testing} onClick={() => void runProxyTest()}>
                  {testing ? '测试中…' : '测试代理连通性'}
                </button>
              </div>

              {testResult ? (
                <div style={{ marginTop: 12 }}>
                  {testResult.ok ? (
                    <div className="kv">
                      <span className="k">出口 IP</span>
                      <span className="v mono">{testResult.ip}</span>
                      <span className="k">归属地</span>
                      <span className="v">
                        {[testResult.country, testResult.region, testResult.city].filter(Boolean).join(' / ') || '—'}
                      </span>
                      <span className="k">时区</span>
                      <span className="v">{testResult.timezone || '—'}</span>
                      <span className="k">延迟</span>
                      <span className="v">{testResult.latencyMs} ms</span>
                    </div>
                  ) : (
                    <div className="issue error">
                      <span className="ico">✕</span>
                      <span>{testResult.error}</span>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="field-hint" style={{ marginTop: 14 }}>
                代理连接失败时启动会被阻止，且不会回退为直连（文档 5 的硬性要求）。
              </div>
            </div>
          ) : null}

          {tab === 'fingerprint' ? (
            <div className="panel">
              <div className="row-inline" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="sub">锁定的项在“重新随机”时保持不动</span>
                <span className="sub">
                  {kernelRelease ? `内核 ${kernelRelease.version} · ${kernelRelease.supportsDisableSpoofing ? '支持' : '不支持'} --disable-spoofing` : ''}
                </span>
              </div>

              <FpRow
                label="指纹种子"
                hint="32 位整数，决定大部分随机项"
                locked={Boolean(locks.seed)}
                onLock={() => void lock('seed', Boolean(locks.seed))}
                onReroll={() => void reroll(['seed'])}
              >
                <input
                  className="input mono"
                  type="number"
                  min={1}
                  max={2147483647}
                  value={profile.seed}
                  onChange={(e) => patch('seed', Number(e.target.value), true)}
                />
              </FpRow>

              <FpRow
                label="操作系统"
                locked={Boolean(locks.os)}
                onLock={() => void lock('os', Boolean(locks.os))}
                onReroll={() => void reroll(['os'])}
              >
                <select className="select" value={profile.os} onChange={(e) => patch('os', e.target.value, true)}>
                  <option value="windows">Windows</option>
                  <option value="macos">macOS</option>
                  <option value="linux">Linux</option>
                </select>
              </FpRow>

              <FpRow
                label="系统版本"
                locked={Boolean(locks.osVersion)}
                onLock={() => void lock('osVersion', Boolean(locks.osVersion))}
                onReroll={() => void reroll(['osVersion'])}
              >
                <select className="select" value={profile.osVersion} onChange={(e) => patch('osVersion', e.target.value, true)}>
                  {(osTemplate?.versions ?? []).map((v) => (
                    <option key={v.version} value={v.version}>
                      {OS_LABEL[profile.os]} {v.version}（{v.cores.join('/')} 核）
                    </option>
                  ))}
                  {!osTemplate?.versions.some((v) => v.version === profile.osVersion) ? (
                    <option value={profile.osVersion}>{profile.osVersion}（自定义）</option>
                  ) : null}
                </select>
              </FpRow>

              <FpRow
                label="浏览器品牌"
                locked={Boolean(locks.brand)}
                onLock={() => void lock('brand', Boolean(locks.brand))}
                onReroll={() => void reroll(['brand'])}
              >
                <select className="select" value={profile.brand} onChange={(e) => patch('brand', e.target.value, true)}>
                  {(meta?.brands ?? ['Chrome', 'Edge', 'Opera', 'Vivaldi', 'Chromium']).map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </FpRow>

              <FpRow
                label="品牌版本"
                hint="默认与内核大版本一致，否则 UA 与 Client Hints 会矛盾"
                locked={Boolean(locks.brandVersion)}
                onLock={() => void lock('brandVersion', Boolean(locks.brandVersion))}
                onReroll={() => void reroll(['brandVersion'])}
              >
                <input className="input mono" value={profile.brandVersion} onChange={(e) => patch('brandVersion', e.target.value)} />
              </FpRow>

              <FpRow
                label="CPU 核心数"
                locked={Boolean(locks.hardwareConcurrency)}
                onLock={() => void lock('hardwareConcurrency', Boolean(locks.hardwareConcurrency))}
                onReroll={() => void reroll(['hardwareConcurrency'])}
              >
                <input
                  className="input mono"
                  type="number"
                  min={1}
                  max={128}
                  value={profile.hardwareConcurrency}
                  onChange={(e) => patch('hardwareConcurrency', Number(e.target.value), true)}
                />
              </FpRow>

              <FpRow
                label="语言"
                locked={Boolean(locks.lang)}
                onLock={() => void lock('lang', Boolean(locks.lang))}
                onReroll={() => void reroll(['lang'])}
              >
                <select className="select" value={profile.lang} onChange={(e) => patch('lang', e.target.value, true)}>
                  {(meta?.langs ?? [profile.lang]).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </FpRow>

              <FpRow
                label="Accept-Language"
                locked={Boolean(locks.acceptLang)}
                onLock={() => void lock('acceptLang', Boolean(locks.acceptLang))}
                onReroll={() => void reroll(['acceptLang'])}
              >
                <input className="input mono" value={profile.acceptLang} onChange={(e) => patch('acceptLang', e.target.value)} />
              </FpRow>

              <FpRow
                label="时区"
                locked={Boolean(locks.timezone)}
                onLock={() => void lock('timezone', Boolean(locks.timezone))}
                onReroll={() => void reroll(['timezone'])}
              >
                <select className="select" value={profile.timezone} onChange={(e) => patch('timezone', e.target.value, true)}>
                  {(meta?.timezones ?? [profile.timezone]).map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </FpRow>

              <FpRow
                label="窗口尺寸"
                hint="仅窗口大小"
                locked={Boolean(locks.windowSize)}
                onLock={() => void lock('windowSize', Boolean(locks.windowSize))}
                onReroll={() => void reroll(['windowSize'])}
              >
                <div className="row-inline">
                  <input
                    className="input mono"
                    type="number"
                    value={profile.windowSize.width}
                    onChange={(e) => patch('windowSize', { ...profile.windowSize, width: Number(e.target.value) }, true)}
                  />
                  <span className="sub">×</span>
                  <input
                    className="input mono"
                    type="number"
                    value={profile.windowSize.height}
                    onChange={(e) => patch('windowSize', { ...profile.windowSize, height: Number(e.target.value) }, true)}
                  />
                </div>
              </FpRow>

              <div style={{ marginTop: 16 }}>
                <h2>伪装开关</h2>
                <div className="grid-3">
                  {SPOOF_LABELS.map((s) => (
                    <label key={s.key} className="switch" title={s.hint} style={{ padding: '4px 0' }}>
                      <input
                        type="checkbox"
                        checked={profile.spoofing[s.key]}
                        onChange={(e) => patch('spoofing', { ...profile.spoofing, [s.key]: e.target.checked }, true)}
                      />
                      <span style={{ fontSize: 12 }}>{s.label}</span>
                    </label>
                  ))}
                </div>
                {kernelRelease && !kernelRelease.supportsDisableSpoofing ? (
                  <div className="field-hint" style={{ marginTop: 8 }}>
                    当前内核 {kernelRelease.major} 不支持 --disable-spoofing，关闭项只会退化为旧的 --disable-gpu-fingerprint 或无效。
                  </div>
                ) : null}
                {profile.os !== 'windows' ? (
                  <div className="field-hint" style={{ marginTop: 8 }}>
                    当前是 {profile.os} 平台指纹：Windows 上缺少该平台的系统字体，字体伪装会自动关闭（--disable-spoofing=font），
                    否则网页中文会显示成方框。
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="preview">
          <div className="row-inline" style={{ marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>参数预览</h2>
            <div className="spacer" />
            <button className="btn sm ghost" onClick={() => refreshPreview(0)}>
              刷新
            </button>
          </div>
          <div className="field-hint" style={{ marginBottom: 8, wordBreak: 'break-all' }}>
            内核：{preview?.exePath ?? catalog?.resolved?.exePath ?? '未安装'}
          </div>
          <pre>{preview?.preview.map((p) => `${p.flag}${p.value ? '=' + p.value : ''}`).join('\n') ?? '—'}</pre>

          <div className="field-hint" style={{ margin: '10px 0 4px' }}>
            完整命令行（含 user-data-dir）：
          </div>
          <pre style={{ maxHeight: 150 }}>{preview?.args.join('\n') ?? '—'}</pre>

          <div className="issue-list">
            {(preview?.issues ?? issues).length === 0 ? (
              <div className="field-hint">没有检测到矛盾</div>
            ) : (
              (preview?.issues ?? issues).map((i, idx) => (
                <div key={idx} className={'issue ' + i.level}>
                  <span className="ico">{i.level === 'error' ? '✕' : '!'}</span>
                  <span>
                    <span className="mono" style={{ marginRight: 6 }}>
                      {i.field}
                    </span>
                    {i.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FpRow(props: {
  label: string;
  hint?: string;
  locked: boolean;
  onLock: () => void;
  onReroll: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fp-row">
      <div>
        <div className="field-label">{props.label}</div>
        {props.hint ? <div className="field-hint">{props.hint}</div> : null}
      </div>
      <div>{props.children}</div>
      <div className="actions">
        <button className={'icon-btn' + (props.locked ? ' on' : '')} title={props.locked ? '已锁定，点击解锁' : '点击锁定'} onClick={props.onLock}>
          {props.locked ? '🔒' : '🔓'}
        </button>
        <button className="icon-btn" title="单独重新随机" onClick={props.onReroll}>
          🎲
        </button>
      </div>
    </div>
  );
}
