import { useEffect, useRef, useState } from 'react';
import { api, errorText } from './api';
import type { MetaResult, Toast } from './types';
import { Toasts } from './ui';
import { Environments } from './pages/Environments';
import { Editor } from './pages/Editor';
import { Proxies } from './pages/Proxies';
import { Settings } from './pages/Settings';
import { Logs } from './pages/Logs';

type Route =
  | { name: 'env' }
  | { name: 'editor'; id: string }
  | { name: 'proxies' }
  | { name: 'settings' }
  | { name: 'logs' };

export function App() {
  const [route, setRoute] = useState<Route>({ name: 'env' });
  const [meta, setMeta] = useState<MetaResult | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const toast = (kind: Toast['kind'], text: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  };

  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  useEffect(() => {
    void api.app
      .meta()
      .then(setMeta)
      .catch((err) => toast('err', errorText(err)));
  }, []);

  const nav: Array<{ key: 'env' | 'proxies' | 'settings' | 'logs'; icon: string; label: string }> = [
    { key: 'env', icon: '🗂', label: '环境列表' },
    { key: 'proxies', icon: '🌐', label: '代理管理' },
    { key: 'settings', icon: '⚙', label: '设置' },
    { key: 'logs', icon: '📄', label: '日志' },
  ];

  const activeKey = route.name === 'editor' ? 'env' : route.name;

  return (
    <div className="app">
      <div className="titlebar" onDoubleClick={() => void api.window.toggleMaximize()}>
        <div className="brand">
          <div className="logo" />
          <span>KernoQ指纹浏览器</span>
        </div>
        <span className="sub" style={{ marginLeft: 8 }}>
          KernoQ · 基于 fingerprint-chromium
        </span>
        <div className="spacer" />
        <div className="win-btns">
          <button className="win-btn" title="最小化" onClick={() => void api.window.minimize()}>
            —
          </button>
          <button className="win-btn" title="最大化" onClick={() => void api.window.toggleMaximize()}>
            ▢
          </button>
          <button className="win-btn close" title="关闭" onClick={() => void api.window.close()}>
            ✕
          </button>
        </div>
      </div>

      <div className="body">
        <div className="sidebar">
          {nav.map((n) => (
            <button
              key={n.key}
              className={'nav-item' + (activeKey === n.key ? ' active' : '')}
              onClick={() => setRoute({ name: n.key } as Route)}
            >
              <span className="nav-icon">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
          <div className="sidebar-foot">
            <div
              style={{ cursor: 'pointer' }}
              title="在浏览器中打开 KernoQ 官网"
              onClick={() => void api.app.openExternal('https://www.kernoq.top')}
            >
              KernoQ官网：www.kernoq.top
            </div>
          </div>
        </div>

        <div className="content">
          {route.name === 'env' ? (
            <Environments
              toast={toast}
              onEdit={(id) => setRoute({ name: 'editor', id })}
              onOpenSettings={() => setRoute({ name: 'settings' })}
            />
          ) : null}
          {route.name === 'editor' ? (
            <Editor id={route.id} meta={meta} toast={toast} onBack={() => setRoute({ name: 'env' })} />
          ) : null}
          {route.name === 'proxies' ? <Proxies toast={toast} /> : null}
          {route.name === 'settings' ? <Settings toast={toast} /> : null}
          {route.name === 'logs' ? <Logs toast={toast} /> : null}
        </div>
      </div>

      <Toasts items={toasts} dismiss={dismiss} />
    </div>
  );
}
