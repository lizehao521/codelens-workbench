// 主题应用 —— settingsStore.theme → <html data-theme>，system 时监听系统偏好

import { useEffect } from 'react';
import { applyResolvedTheme, useSettingsStore } from '../stores/settingsStore';

/** 应用当前主题（含 system 监听），在 App 根部挂载一次 */
export function useTheme(): void {
  const theme = useSettingsStore((s) => s.settings.theme);
  useEffect(() => {
    applyResolvedTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (): void => applyResolvedTheme(theme);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
}
