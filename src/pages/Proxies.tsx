import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api';
import type { SafeProxy } from '../types';
import { Badge, Empty, Field, Modal } from '../ui';

interface Props {
  toast: (kind: 'ok' | 'err' | 'info', text: string) => void;
}

interface FormState {
  id?: string;
  name: string;
  protocol: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username: string;
  password: string;
  note: string;
}

const emptyForm: FormState = {
  name: '',
  protocol: 'http',
  host: '',
  port: 8080,
  username: '',
  password: '',
  note: '',
};

export function Proxies({ toast }: Props) {
  const [list, setList] = useState<SafeProxy[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [confirming, setConfirming] = useState<SafeProxy | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    try {
      setList(await api.proxies.list());
    } catch (err) {
      toast('err', errorText(err));
    }
  }, [toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function openNew() {
    setForm({ ...emptyForm });
  }

  function openEdit(p: SafeProxy) {
    setForm({
      id: p.id,
      name: p.name,
      protocol: p.protocol,
      host: p.host,
      port: p.port,
      username: p.username,
      password: '',
      note: p.note,
    });
  }

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await api.proxies.upsert({
        id: form.id,
        name: form.name,
        protocol: form.protocol,
        host: form.host,
        port: Number(form.port),
        username: form.username,
        password: form.password === '' && form.id ? undefined : form.password,
        note: form.note,
      });
      toast('ok', `代理「${saved.name}」已保存${saved.hasPassword ? '（密码已用 DPAPI 加密存储）' : ''}`);
      setForm(null);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function test(p: SafeProxy) {
    setTesting(p.id);
    try {
      const res = await api.proxies.test(p.id);
      if (res.ok) {
        toast('ok', `「${p.name}」可用：出口 ${res.ip}${res.country ? ' · ' + res.country : ''} · ${res.latencyMs}ms`);
      } else {
        toast('err', `「${p.name}」不可用：${res.error ?? '未知原因'}`);
      }
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    } finally {
      setTesting(null);
    }
  }

  async function remove() {
    if (!confirming) return;
    const target = confirming;
    setConfirming(null);
    try {
      await api.proxies.remove(target.id);
      toast('ok', `已删除代理「${target.name}」`);
      await reload();
    } catch (err) {
      toast('err', errorText(err));
    }
  }

  return (
    <div>
      <div className="page-head">
        <h1>代理管理</h1>
        <span className="sub">{list.length} 个代理 · 密码以 Windows DPAPI 加密保存，界面与日志不回显</span>
        <div className="spacer" />
        <button className="btn" onClick={() => void reload()}>
          刷新
        </button>
        <button className="btn primary" onClick={openNew}>
          + 添加代理
        </button>
      </div>

      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        {list.length === 0 ? (
          <Empty
            icon="🌐"
            title="还没有代理"
            hint="指纹浏览器必须搭配独立出口；内核本身不支持带账号密码的代理，认证由启动器内置转发层完成"
            action={
              <button className="btn primary" onClick={openNew}>
                + 添加第一个代理
              </button>
            }
          />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>名称</th>
                <th style={{ width: 210 }}>地址</th>
                <th style={{ width: 130 }}>账号</th>
                <th style={{ width: 220 }}>最近测试</th>
                <th style={{ width: 170 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div>{p.name}</div>
                    {p.note ? <div className="sub ellipsis" style={{ fontSize: 11 }} title={p.note}>{p.note}</div> : null}
                  </td>
                  <td className="mono">
                    {p.protocol}://{p.host}:{p.port}
                  </td>
                  <td>
                    {p.username ? (
                      <span className="mono">
                        {p.username}
                        {p.hasPassword ? ' · 已设密码' : ' · 无密码'}
                      </span>
                    ) : (
                      <span className="sub">免认证</span>
                    )}
                  </td>
                  <td>
                    {p.lastTest ? (
                      p.lastTest.ok ? (
                        <div>
                          <Badge kind="ok">可用 {p.lastTest.latencyMs}ms</Badge>
                          <div className="mono" style={{ fontSize: 11, marginTop: 3 }}>
                            {p.lastTest.ip} {p.lastTest.country ? '· ' + p.lastTest.country : ''}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <Badge kind="err">不可用</Badge>
                          <div className="sub" style={{ fontSize: 11, marginTop: 3 }} title={p.lastTest.error}>
                            {p.lastTest.error}
                          </div>
                        </div>
                      )
                    ) : (
                      <span className="sub">尚未测试</span>
                    )}
                  </td>
                  <td>
                    <div className="row-actions">
                      <button className="btn sm" disabled={testing === p.id} onClick={() => void test(p)}>
                        {testing === p.id ? '测试中…' : '测试'}
                      </button>
                      <button className="btn sm" onClick={() => openEdit(p)}>
                        编辑
                      </button>
                      <button className="btn sm ghost" onClick={() => setConfirming(p)}>
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {form ? (
        <Modal
          title={form.id ? '编辑代理' : '添加代理'}
          onClose={() => setForm(null)}
          footer={
            <>
              <button className="btn" onClick={() => setForm(null)}>
                取消
              </button>
              <button className="btn primary" disabled={saving} onClick={() => void save()}>
                {saving ? '保存中…' : '保存'}
              </button>
            </>
          }
        >
          <div className="grid-2">
            <Field label="名称" hint="留空则自动用 host:port">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="协议">
              <select
                className="select"
                value={form.protocol}
                onChange={(e) => setForm({ ...form, protocol: e.target.value as FormState['protocol'] })}
              >
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
                <option value="socks5">SOCKS5</option>
              </select>
            </Field>
            <Field label="主机">
              <input className="input mono" placeholder="gate.example.com" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} />
            </Field>
            <Field label="端口">
              <input
                className="input mono"
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
              />
            </Field>
            <Field label="用户名">
              <input className="input mono" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </Field>
            <Field
              label="密码"
              hint={form.id ? '留空表示不修改已保存的密码' : '保存后以 DPAPI 加密，不会出现在日志里'}
            >
              <input
                className="input mono"
                type="password"
                placeholder={form.id ? '（保持不变）' : ''}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </Field>
          </div>
          <Field label="备注">
            <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
        </Modal>
      ) : null}

      {confirming ? (
        <Modal
          title={`删除代理「${confirming.name}」`}
          onClose={() => setConfirming(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirming(null)}>
                取消
              </button>
              <button className="btn danger" onClick={() => void remove()}>
                删除
              </button>
            </>
          }
        >
          <p className="sub" style={{ margin: 0 }}>
            引用该代理的环境会自动解绑，之后将以直连方式启动（会暴露本机 IP）。
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
