// AutoRecoveryModal —— 自动恢复模式弹窗（设备标识不匹配时触发）
// 检测到 SESSION_ACCESS_DENIED 时自动弹出，引导用户输入恢复码认领会话
// 原因可能是：服务端重启、或新建会话轮换了设备令牌

import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { useUiStore } from '../../stores/uiStore';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { recoverSession } from '../../services/api';
import { loadDeviceToken, saveDeviceToken } from '../../lib/device-store';
import { cn } from '../../lib/cn';

export function AutoRecoveryModal() {
  const {
    autoRecovery,
    cancelAutoRecovery,
    setAutoRecoveryInput,
    setAutoRecoveryError,
    setAutoRecoveryLoading,
    pushToast,
  } = useUiStore();
  const { loadList, selectSession } = useServerSessionStore();
  const [localInput, setLocalInput] = useState(autoRecovery.input);

  const handleInputChange = (value: string) => {
    const upper = value.toUpperCase();
    setLocalInput(upper);
    setAutoRecoveryInput(upper);
    if (autoRecovery.error) setAutoRecoveryError(null);
  };

  const handleRecover = async (): Promise<void> => {
    const code = localInput.trim();
    if (!/^[A-Z2-9]{8}$/.test(code)) {
      setAutoRecoveryError('恢复码为 8 位，不含 0/O/1/I');
      return;
    }
    // 使用该会话专属的 deviceToken 进行恢复
    const sessionId = autoRecovery.sessionId;
    const deviceToken = sessionId ? loadDeviceToken(sessionId) : null;
    if (!deviceToken) {
      setAutoRecoveryError('该会话无设备标识，无法恢复');
      return;
    }
    setAutoRecoveryError(null);
    setAutoRecoveryLoading(true);
    try {
      const data = await recoverSession(code, deviceToken);
      // 恢复成功：保存新令牌到该会话映射，重新加载列表并选中恢复的会话
      if (data.deviceToken && data.session.id) {
        saveDeviceToken(data.deviceToken, data.session.id);
      }
      await loadList();
      await selectSession(data.session.id);
      cancelAutoRecovery();
      setLocalInput('');
      pushToast({ message: '会话已恢复', variant: 'success' });
    } catch (err) {
      setAutoRecoveryError(err instanceof Error ? err.message : '恢复失败');
    } finally {
      setAutoRecoveryLoading(false);
    }
  };

  const handleCancel = (): void => {
    cancelAutoRecovery();
    setLocalInput('');
  };

  if (!autoRecovery.active) return null;

  return (
    <Modal
      open={autoRecovery.active}
      onClose={handleCancel}
      title="会话访问受限"
      maxWidth={420}
    >
      <div className="space-y-3">
        <div className="flex items-start gap-2 rounded bg-warning-subtle p-2.5 text-xs text-text-primary">
          <AlertCircle size={14} className="mt-0.5 shrink-0 text-warning" />
          <p>
            检测到设备标识不匹配（服务端重启或新建会话轮换令牌导致）。
            请输入该会话的 <strong>8 位恢复码</strong> 以认领并恢复访问。
            恢复码使用一次后立即失效。
          </p>
        </div>

        <input
          value={localInput}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder="8 位恢复码"
          maxLength={8}
          aria-label="恢复码"
          disabled={autoRecovery.loading}
          className={cn(
            'w-full rounded border bg-bg-primary px-3 py-2 text-center font-mono text-lg tracking-[0.3em] text-text-primary',
            'transition-colors duration-150 focus:border-accent disabled:opacity-50',
            autoRecovery.error && 'border-danger focus:border-danger',
          )}
        />
        {autoRecovery.error && (
          <p className="text-xs text-danger" role="alert">
            {autoRecovery.error}
          </p>
        )}
        <button
          type="button"
          onClick={handleRecover}
          disabled={autoRecovery.loading || !localInput.trim()}
          className={cn(
            'w-full rounded py-2 text-sm font-medium transition-colors duration-150',
            autoRecovery.loading
              ? 'bg-accent/50 text-text-on-accent/50 cursor-not-allowed'
              : 'bg-accent text-text-on-accent hover:bg-accent-hover',
          )}
        >
          {autoRecovery.loading ? '恢复中…' : '恢复会话'}
        </button>

        <button
          type="button"
          onClick={handleCancel}
          disabled={autoRecovery.loading}
          className="w-full text-center text-xs text-text-tertiary hover:text-text-secondary transition-colors duration-150 disabled:opacity-50"
        >
          取消（稍后手动恢复）
        </button>
      </div>
    </Modal>
  );
}