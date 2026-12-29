// 设置分区 ④ —— 管理员令牌（管理面）：一次性输入，仅存当前标签页 sessionStorage，关闭标签页即失效。

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { clearAdminToken, getAdminToken, setAdminToken } from '../../services/admin-token';

export function AdminTokenPanel() {
  const [value, setValue] = useState('');
  const [configured, setConfigured] = useState(() => getAdminToken().length > 0);

  const canSave = value.trim().length > 0;

  const save = (): void => {
    const trimmed = value.trim();
    if (!trimmed) return; // 空输入不得静默清除已有令牌（清除请用独立按钮）
    setAdminToken(trimmed);
    setConfigured(true);
    setValue('');
  };

  const clear = (): void => {
    clearAdminToken();
    setConfigured(false);
    setValue('');
  };

  return (
    <section>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-text-primary">
        <KeyRound size={14} className="text-text-secondary" />
        管理员令牌（管理面）
      </h3>
      <p className="mb-2 text-xs text-text-tertiary">
        服务端配置了 ADMIN_TOKEN，或经反向代理/容器远程访问管理面（MCP/插件/检查点/沙箱授权）时，
        需填写与服务端一致的令牌。令牌仅保存在当前标签页 sessionStorage，关闭标签页即失效；服务端未配置时可留空。
      </p>
      <div className="space-y-2 rounded-md border border-border-subtle bg-bg-primary px-2.5 py-2">
        <div className="flex items-center gap-2">
          <input
            type="password"
            aria-label="管理员令牌"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="粘贴 ADMIN_TOKEN（输入后点保存）"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-md border border-border-subtle bg-bg-inset px-2.5 py-1.5 font-mono text-xs text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <button
            type="button"
            onClick={save}
            disabled={!canSave}
            className="shrink-0 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            保存令牌
          </button>
          <button
            type="button"
            onClick={clear}
            className="shrink-0 rounded-md border border-border-subtle px-2.5 py-1.5 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent"
          >
            清除令牌
          </button>
        </div>
        <p className="text-xs text-text-secondary">
          {configured
            ? '当前：已配置（已携带 X-Codelens-Admin-Token）'
            : '当前：未配置（服务端未设 ADMIN_TOKEN 且本机访问时可用）'}
        </p>
      </div>
    </section>
  );
}
