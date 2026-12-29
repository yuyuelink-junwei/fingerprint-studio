import { useState } from 'react';
import {
  MAX_START_URLS,
  URL_PRESET_GROUPS,
  URL_PRESETS,
  dedupeUrls,
  isValidStartUrl,
  normalizeUrl,
} from '../../electron/core/url-presets';

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  /** 只读（例如环境正在运行） */
  disabled?: boolean;
}

/**
 * 启动 URL 选择器：预定义站点可点选多个（再点一次取消），也可手动添加任意地址。
 * 新建环境与编辑环境共用，选中顺序即标签页打开顺序。
 */
export function UrlPicker({ value, onChange, disabled }: Props) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const selected = dedupeUrls(value ?? []);

  function toggle(url: string) {
    if (disabled) return;
    const has = selected.includes(url);
    const next = has ? selected.filter((u) => u !== url) : [...selected, url];
    if (!has && next.length > MAX_START_URLS) {
      setError(`最多 ${MAX_START_URLS} 个启动 URL`);
      return;
    }
    setError('');
    onChange(next);
  }

  function addDraft() {
    if (disabled) return;
    const url = normalizeUrl(draft);
    if (!url || !isValidStartUrl(url)) {
      setError('请输入合法地址，例如 https://blog.kernoq.top 或 example.com');
      return;
    }
    if (selected.includes(url)) {
      setError('该地址已在列表里');
      return;
    }
    if (selected.length >= MAX_START_URLS) {
      setError(`最多 ${MAX_START_URLS} 个启动 URL`);
      return;
    }
    setError('');
    setDraft('');
    onChange([...selected, url]);
  }

  const remove = (url: string) => {
    if (disabled) return;
    setError('');
    onChange(selected.filter((u) => u !== url));
  };

  return (
    <div>
      <div className="field-label">启动 URL（可多选）</div>
      <div className="field-hint" style={{ marginBottom: 8 }}>
        点选下面的预定义站点（再点一次取消），或手动添加任意地址；顺序即标签页打开顺序，留空则打开默认页 https://ippure.com。
      </div>

      {URL_PRESET_GROUPS.map((group) => (
        <div key={group} className="row-inline" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          <span className="sub" style={{ minWidth: 34, fontSize: 12, color: 'var(--muted)' }}>
            {group}
          </span>
          {URL_PRESETS.filter((p) => p.group === group).map((preset) => {
            const on = selected.includes(preset.url);
            return (
              <button
                key={preset.id}
                type="button"
                className={'btn sm' + (on ? ' primary' : ' ghost')}
                title={preset.url}
                disabled={disabled}
                onClick={() => toggle(preset.url)}
              >
                {on ? '✓ ' : ''}
                {preset.label}
              </button>
            );
          })}
        </div>
      ))}

      <div className="row-inline" style={{ gap: 8, marginTop: 10 }}>
        <input
          className="input mono"
          placeholder="手动添加：https://example.com 或 example.com"
          value={draft}
          disabled={disabled}
          onChange={(e) => {
            setDraft(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addDraft();
            }
          }}
        />
        <button className="btn sm" type="button" disabled={disabled || !draft.trim()} onClick={addDraft}>
          添加
        </button>
      </div>

      {error ? (
        <div className="field-hint" style={{ color: 'var(--danger, #d33)', marginTop: 6 }}>
          {error}
        </div>
      ) : null}

      <div style={{ marginTop: 10 }}>
        {selected.length === 0 ? (
          <div className="field-hint">未选择：启动后打开默认页 https://ippure.com。</div>
        ) : (
          selected.map((url, i) => (
            <div key={url} className="row-inline" style={{ gap: 8, marginBottom: 4 }}>
              <span className="sub mono" style={{ width: 22, textAlign: 'right' }}>
                {i + 1}
              </span>
              <span className="mono" style={{ flex: 1, wordBreak: 'break-all', fontSize: 12 }}>
                {url}
              </span>
              <button
                type="button"
                className="btn sm ghost"
                title="移除"
                disabled={disabled}
                onClick={() => remove(url)}
              >
                ✕
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
