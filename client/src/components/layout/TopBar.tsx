// 顶栏 —— 品牌 + 会话标题 + 模型胶囊 + 主题 + 设置。
// 「纸与墨」：无边框，透明浮在案头纸色上；朱砂印章作品牌标，衬线字作字标。
// 工具技能等治理入口已移到左侧能力导航 / 右栏「能力」页，顶栏不再堆按钮。

import { useState } from 'react';
import { Code2, Download, History, Monitor, Moon, Settings, Sun } from 'lucide-react';
import type { ThemeMode } from '../../types';
import { useActiveServerSession, useServerSessionStore } from '../../stores/serverSessionStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUiStore } from '../../stores/uiStore';
import { IconButton } from '../common/IconButton';
import { exportSessionMarkdown } from '../../services/api';
import { downloadTextFile, sanitizeFilename } from '../../lib/download';

const THEME_ORDER: ThemeMode[] = ['system', 'dark', 'light'];
const THEME_META: Record<ThemeMode, { icon: typeof Moon; label: string }> = {
  system: { icon: Monitor, label: '跟随系统' },
  dark: { icon: Moon, label: '深色' },
  light: { icon: Sun, label: '浅色' },
};

export function TopBar() {
  const session = useActiveServerSession();
  const theme = useSettingsStore((s) => s.settings.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const provider = useSettingsStore((s) => s.settings.provider);
  const model = useSettingsStore((s) => s.settings.model);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen);
  const deviceToken = useServerSessionStore((s) => s.deviceToken);
  const [exporting, setExporting] = useState(false);

  const exportMarkdown = async (): Promise<void> => {
    if (!session || exporting) return;
    setExporting(true);
    try {
      const markdown = await exportSessionMarkdown(session.id, deviceToken);
      downloadTextFile(`${sanitizeFilename(session.title)}.md`, markdown);
      useUiStore.getState().pushToast({ message: '已导出 Markdown', variant: 'success' });
    } catch (err) {
      useUiStore.getState().pushToast({
        message: err instanceof Error ? err.message : '导出失败',
        variant: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  const cycleTheme = (): void => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length];
    setTheme(next);
  };

  const ThemeIcon = (THEME_META[theme] ?? THEME_META.system).icon;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 px-4 max-md:px-3">
      {/* 平板（768-1023）：左栏隐藏，用抽屉打开会话列表 */}
      <IconButton
        icon={<History size={20} />}
        label="历史会话"
        alwaysVisible
        className="hidden md:inline-flex lg:hidden"
        onClick={() => setSidebarOpen(true)}
      />

      {/* 品牌：朱砂印章 + 衬线字标 + 等宽小标 */}
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-accent text-text-on-accent shadow-sm">
          <Code2 size={17} strokeWidth={2.2} />
        </span>
        <div className="flex flex-col justify-center">
          <span className="app-serif text-[17px] font-semibold leading-none tracking-tight text-text-primary">
            CodeLens
          </span>
          <span className="app-kicker mt-1 hidden leading-none text-text-tertiary sm:block">
            本地 Agent 工作台
          </span>
        </div>
      </div>

      <div className="mx-1 h-6 w-px bg-border" aria-hidden="true" />

      <h1 className="min-w-0 flex-1 truncate text-sm text-text-secondary" title={session?.title}>
        {session?.title ?? '新会话'}
      </h1>

      {session && (
        <IconButton
          icon={<Download size={20} />}
          label="导出 Markdown"
          alwaysVisible
          disabled={exporting}
          onClick={() => void exportMarkdown()}
        />
      )}

      <nav aria-label="其他工作台" className="hidden items-center gap-0.5 md:flex">
        <a
          href="/evo/"
          target="_blank"
          rel="noreferrer"
          title="推演工作台（新标签页打开）"
          className="rounded-full px-2.5 py-1 text-xs text-text-tertiary transition-colors duration-150 hover:bg-bg-tertiary hover:text-accent"
        >
          推演
        </a>
        <span className="text-border" aria-hidden="true">/</span>
        <a
          href="/rsi"
          target="_blank"
          rel="noreferrer"
          title="RSI 看板（新标签页打开）"
          className="rounded-full px-2.5 py-1 text-xs text-text-tertiary transition-colors duration-150 hover:bg-bg-tertiary hover:text-accent"
        >
          RSI 看板
        </a>
      </nav>

      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        title={`当前上游：${provider} / ${model || '未选择模型'}（点击切换）`}
        className="hidden max-w-[240px] items-center gap-1.5 rounded-full border border-border bg-bg-secondary px-3 py-1.5 text-xs text-text-secondary transition-colors duration-150 hover:border-accent hover:text-accent sm:flex"
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
        <span className="truncate font-mono text-[11px]">{model || '选择模型'}</span>
      </button>

      <IconButton
        icon={<ThemeIcon size={20} />}
        label={`主题：${(THEME_META[theme] ?? THEME_META.system).label}（点击切换）`}
        alwaysVisible
        onClick={cycleTheme}
      />
      <IconButton
        icon={<Settings size={20} />}
        label="设置"
        alwaysVisible
        onClick={() => setSettingsOpen(true)}
      />
    </header>
  );
}
