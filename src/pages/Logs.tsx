import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api';
import { Badge } from '../ui';

export function Logs(props: { toast: (kind: 'ok' | 'err' | 'info', text: string) => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState('');
  const [auto, setAuto] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.app.tailLog(400);
      setText(res.text);
      setFile(res.file);
    } catch (err) {
      props.toast('err', errorText(err));
    }
  }, [props]);

  useEffect(() => {
    void load();
    if (!auto) return;
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [auto, load]);

  return (
    <div>
      <div className="page-head">
        <h1>日志</h1>
        <Badge kind="muted">{file || '...'}</Badge>
        <span className="sub">代理密码与 Cookie 在写入前已脱敏</span>
        <div className="spacer" />
        <label className="switch">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>自动刷新</span>
        </label>
        <button className="btn" onClick={() => void load()}>
          刷新
        </button>
        <button className="btn" onClick={() => void api.app.openLogs()}>
          打开文件
        </button>
      </div>
      <div className="log-view">{text}</div>
    </div>
  );
}
