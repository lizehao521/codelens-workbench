/**
 * 审计台一键导出按钮：MD / JSON 两种格式。
 * 脱敏与文件名净化由服务端导出契约负责；客户端只负责取 Blob 并触发下载。
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { exportRunAudit } from '../../services/api';
import { useServerSessionStore } from '../../stores/serverSessionStore';

interface Props {
  runId: string;
}

type Format = 'md' | 'json';

const FORMATS: Array<{ format: Format; label: string; title: string }> = [
  { format: 'md', label: '导出 MD', title: '导出本次运行的审计判据报告（Markdown，已脱敏）' },
  { format: 'json', label: '导出 JSON', title: '导出本次运行的审计判据报告（JSON，已脱敏）' },
];

/** 下载名兜底净化：runId 来自 URL，仍可能含路径分隔符或引号。 */
function safeRunSlug(runId: string): string {
  return runId.replace(/[^\w.-]/g, '_').replace(/\.\./g, '_').slice(0, 40) || 'run';
}

export function AuditExportButton({ runId }: Props) {
  const [busy, setBusy] = useState<Format | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async (format: Format): Promise<void> => {
    const slug = safeRunSlug(runId);
    setBusy(format);
    setError(null);
    let url: string | null = null;
    let anchor: HTMLAnchorElement | null = null;
    try {
      const token = useServerSessionStore.getState().deviceToken;
      const blob = await exportRunAudit(runId, format, token);
      url = URL.createObjectURL(blob);
      anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `codelens-audit-${slug}.${format}`;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : `导出失败（${format.toUpperCase()}），请稍后重试`);
    } finally {
      anchor?.remove();
      if (url) { const target = url; setTimeout(() => URL.revokeObjectURL(target), 0); }
      setBusy(null);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5" data-testid="audit-export">
      {FORMATS.map(({ format, label, title }) => (
        <button
          key={format}
          type="button"
          onClick={() => void handleExport(format)}
          disabled={busy !== null || !runId}
          aria-label={`${label}（${runId}）`}
          aria-busy={busy === format}
          title={title}
          className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs text-text-secondary hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
        >
          <Download size={12} /> {busy === format ? '导出中…' : label}
        </button>
      ))}
      {error && (
        <span role="alert" className="text-[11px] text-danger">
          导出失败：{error}
        </span>
      )}
    </div>
  );
}
