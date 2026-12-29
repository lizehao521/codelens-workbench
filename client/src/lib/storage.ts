// localStorage 持久化层（v2.0）—— 仅设置与设备标识；会话本体在服务端 SQLite
// 纯函数友好：所有导出函数不依赖 React，可在 vitest 中直接测试。

import type { Settings, ThemeMode } from '../types';
import { CHANNEL_MODES } from '@contracts/session';

export const SETTINGS_KEY = 'codeagent.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  // 默认接入本地模型中转服务；密钥由 client/.env.local 在运行时注入，不写进源码/构建产物。
  provider: 'custom',
  model: '平衡',
  // 默认不给任何公网地址：自定义端点必须由用户在设置里显式填写（避免明文 HTTP 打公网 IP）
  customBaseUrl: '',
  apiKey: '',
  rememberApiKey: false,
  theme: 'system',
  channelMode: 'auto',
};

const THEME_MODES: ThemeMode[] = ['system', 'dark', 'light'];

export function sanitizeSettings(parsed: unknown): Settings {
  const raw = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
  const out: Settings = {
    provider: typeof raw.provider === 'string' && raw.provider ? raw.provider : DEFAULT_SETTINGS.provider,
    model: typeof raw.model === 'string' && raw.model ? raw.model : DEFAULT_SETTINGS.model,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    rememberApiKey: raw.rememberApiKey === true,
    theme: THEME_MODES.includes(raw.theme as ThemeMode) ? (raw.theme as ThemeMode) : 'system',
  };
  if (typeof raw.customBaseUrl === 'string' && raw.customBaseUrl) {
    // NEW23 L-02：旧实现接受任意字符串。localStorage 被写入 `javascript:` / `file:` /
    // `data:` 后，该值会经 agent-request.ts 进入请求体，最终由服务端 providers 发起
    // fetch —— 前端至少要把非 http(s) 挡在门外。非法 URL 直接丢弃，回落默认值。
    try {
      const parsed = new URL(raw.customBaseUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        out.customBaseUrl = raw.customBaseUrl;
      }
    } catch (err) {
      // 不是合法 URL：丢弃，保持 DEFAULT_SETTINGS.customBaseUrl（空串）；留痕不静默。
      console.warn('[storage] customBaseUrl 不是合法 URL，已丢弃:', err instanceof Error ? err.message : err);
    }
  }
  if (typeof raw.channelMode === 'string' && (CHANNEL_MODES as readonly string[]).includes(raw.channelMode)) {
    out.channelMode = raw.channelMode as Settings['channelMode'];
  }
  return out;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** 保存设置，返回是否成功（配额满时降级为内存态） */
export function saveSettings(settings: Settings): boolean {
  try {
    const toStore = settings.rememberApiKey ? settings : { ...settings, apiKey: '' };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(toStore));
    return true;
  } catch {
    return false;
  }
}

/** 清除已持久化的 BYOK 密钥（保留其他设置） */
export function clearStoredApiKey(): void {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    parsed.apiKey = '';
    parsed.rememberApiKey = false;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed));
  } catch (err) {
    console.warn('[storage] 清除已存 API Key 失败（忽略，无持久化场景）:', err instanceof Error ? err.message : err);
  }
}

/** 多标签同步：设置变更（主题等）以磁盘为准 */
export function onStorageChange(handler: () => void): () => void {
  const listener = (e: StorageEvent): void => {
    if (e.key === null || e.key === SETTINGS_KEY) {
      handler();
    }
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
