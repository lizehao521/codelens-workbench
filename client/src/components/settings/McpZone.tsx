// 设置分区 ③ —— MCP 连接器（P1）：stdio server 增删改 + 连接/断开 + 工具清单
// AC-12：未连接的 server 其工具不进入下发清单（模型不可见）—— 由服务端注册表保证

import { useCallback, useEffect, useState } from 'react';
import { Loader, Plug, PlugZap, Plus, Trash2, ChevronDown, ChevronUp, TriangleAlert, CheckCircle, RefreshCw } from 'lucide-react';
import type { McpServer, McpServerStatus, McpToolCacheEntry, McpCapabilities } from '../../types';
import {
  connectMcpServer,
  createMcpServer,
  deleteMcpServer,
  disconnectMcpServer,
  listMcpServers,
} from '../../services/api';
import { useUiStore } from '../../stores/uiStore';
import { Field } from './FormControls';
import { cn } from '../../lib/cn';

const STATUS_META: Record<McpServerStatus, { label: string; className: string }> = {
  disconnected: { label: '未连接', className: 'text-text-tertiary' },
  connecting: { label: '连接中', className: 'text-accent' },
  connected: { label: '已连接', className: 'text-success' },
  failed: { label: '连接失败', className: 'text-danger' },
};

interface DraftServer {
  name: string;
  command: string;
  args: string;
  env: string;
}

const EMPTY_DRAFT: DraftServer = { name: '', command: '', args: '', env: '' };

function formatTimeAgo(ts: number | null | undefined): string {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 1000) return '刚刚';
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s 前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m 前`;
  return `${Math.floor(diff / 3_600_000)}h 前`;
}

function renderCapabilityBadge(cap: McpCapabilities) {
  return (
    <span className="flex items-center gap-1 text-xs text-text-tertiary">
      {cap.tools && <span className="flex items-center gap-0.5"><CheckCircle size={10} className="text-success" />工具</span>}
      {cap.resources && <span className="flex items-center gap-0.5"><CheckCircle size={10} className="text-success" />资源</span>}
      {cap.prompts && <span className="flex items-center gap-0.5"><CheckCircle size={10} className="text-success" />提示</span>}
      {!cap.tools && !cap.resources && !cap.prompts && <span className="text-text-tertiary">无</span>}
    </span>
  );
}

function renderToolSchemaPreview(tool: McpToolCacheEntry) {
  // 外部 MCP 返回的 schema 不可信：properties 须为对象，required 须为字符串数组，畸形按空处理。
  const schema = tool.inputSchema && typeof tool.inputSchema === 'object' ? (tool.inputSchema as Record<string, unknown>) : null;
  const rawProps = schema?.properties;
  const props = rawProps && typeof rawProps === 'object' && !Array.isArray(rawProps) ? (rawProps as Record<string, unknown>) : null;
  const rawReq = schema?.required;
  const required = Array.isArray(rawReq) ? rawReq.filter((x): x is string => typeof x === 'string') : [];

  if (!props || Object.keys(props).length === 0) return null;

  return (
    <details className="group">
      <summary className="flex items-center gap-1 cursor-pointer text-xs text-text-secondary hover:text-text-primary">
        <span>参数 Schema</span>
        <ChevronDown size={10} className="transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="mt-1 ml-4 space-y-0.5 font-mono text-[11px] text-text-tertiary border-l border-border-subtle pl-2">
        {Object.entries(props).map(([key, schema]) => {
          const s = schema && typeof schema === 'object' && !Array.isArray(schema) ? (schema as Record<string, unknown>) : {};
          const isRequired = required.includes(key);
          const type = typeof s.type === 'string' ? s.type : undefined;
          const desc = typeof s.description === 'string' ? s.description : undefined;
          return (
            <div key={key} className="flex items-start gap-1">
              <span className="shrink-0 text-accent">{key}</span>
              <span className="text-text-tertiary">{isRequired ? ' (必填)' : ' (可选)'}</span>
              {type && <span className="text-text-secondary">: {type}</span>}
              {desc && <span className="text-text-tertiary"> — {desc}</span>}
            </div>
          );
        })}
      </div>
    </details>
  );
}

export function McpZone() {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<DraftServer | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const pushToast = useUiStore((s) => s.pushToast);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const data = await listMcpServers();
      setServers(data.servers);
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'MCP 列表加载失败', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (): Promise<void> => {
    if (!draft) return;
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) {
      setDraftError('名称与启动命令必填');
      return;
    }
    let env: Record<string, string> = {};
    if (draft.env.trim()) {
      try {
        const parsed = JSON.parse(draft.env) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('bad');
        env = parsed as Record<string, string>;
      } catch {
        setDraftError('env 必须是 JSON 对象，如 {"KEY":"value"}');
        return;
      }
    }
    setDraftError(null);
    try {
      await createMcpServer({
        name,
        command,
        args: draft.args.split('\n').map((s) => s.trim()).filter(Boolean),
        env,
      });
      setDraft(null);
      pushToast({ message: '已添加 MCP Server', variant: 'success' });
      await load();
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '添加失败');
    }
  };

  const handleConnect = async (id: string): Promise<void> => {
    setBusyId(id);
    try {
      const result = await connectMcpServer(id);
      if (result.conflicts && result.conflicts.length > 0) {
        pushToast({ message: `连接成功但存在工具冲突：${result.conflicts.join('；')}`, variant: 'error' });
      }
      await load();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '连接失败', variant: 'error' });
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (id: string): Promise<void> => {
    setBusyId(id);
    try {
      await disconnectMcpServer(id);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string): Promise<void> => {
    setBusyId(id);
    try {
      await deleteMcpServer(id);
      await load();
      pushToast({ message: '已删除', variant: 'info' });
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '删除失败', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-text-secondary">
        <Loader size={14} className="animate-spin" /> 加载 MCP 配置…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-tertiary">
        MCP Server 以 stdio 方式按需启动。未连接时其工具不会下发给模型；连接后工具以
        <span className="mx-1 font-mono">mcp.&lt;server&gt;.&lt;tool&gt;</span>
        规范名注册。
      </p>

      {servers.length === 0 && !draft && <p className="text-sm text-text-secondary">还没有配置 MCP Server。</p>}

      <ul className="space-y-2">
        {servers.map((server) => {
          const meta = STATUS_META[server.status] ?? { label: server.status, className: 'text-text-tertiary' };
          const busy = busyId === server.id;
          const isExpanded = expandedId === server.id;

          return (
            <li key={server.id} className="rounded-md border border-border-subtle bg-bg-primary p-2.5">
              <div className="flex items-center gap-2">
                <Plug size={14} className="shrink-0 text-text-secondary" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">{server.name}</span>
                <span className={cn('shrink-0 text-xs', meta.className)}>
                  {meta.label}
                  {server.reconnectAttempts && server.reconnectAttempts > 0 && (
                    <span className="ml-1.5 flex items-center gap-0.5 text-warning">
                      <RefreshCw size={10} className="animate-spin" />
                      重试 {server.reconnectAttempts}/5
                    </span>
                  )}
                </span>
                {server.status === 'connected' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisconnect(server.id)}
                    className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-text-secondary transition-colors duration-150 hover:border-accent hover:text-accent disabled:opacity-50"
                  >
                    断开
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConnect(server.id)}
                    className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-text-secondary transition-colors duration-150 hover:border-accent hover:text-accent disabled:opacity-50"
                  >
                    连接
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setExpandedId(isExpanded ? null : server.id)}
                  className="shrink-0 rounded p-1 text-text-tertiary transition-colors duration-150 hover:bg-accent-subtle hover:text-accent disabled:opacity-50"
                  aria-label={isExpanded ? '收起详情' : '展开详情'}
                >
                  {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete(server.id)}
                  aria-label={`删除 ${server.name}`}
                  className="shrink-0 rounded p-1 text-text-tertiary transition-colors duration-150 hover:bg-danger-subtle hover:text-danger disabled:opacity-50"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <p className="mt-1 truncate font-mono text-xs text-text-tertiary" title={`${server.command} ${server.args.join(' ')}`}>
                {server.command} {server.args.join(' ')}
              </p>

              {/* Capabilities & Heartbeat */}
              {server.status === 'connected' && (
                <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-text-tertiary">
                  <span className="flex items-center gap-1">
                    <span className="text-text-secondary">能力：</span>
                    {renderCapabilityBadge(server.capabilities ?? { tools: false, resources: false, prompts: false })}
                  </span>
                  {server.lastHeartbeat && (
                    <span className="flex items-center gap-1">
                      <span className="text-text-secondary">心跳：</span>
                      <span className="text-success">{formatTimeAgo(server.lastHeartbeat)}</span>
                    </span>
                  )}
                </div>
              )}

              {/* Tools list */}
              {server.status === 'connected' && server.tools.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {server.tools.map((toolName) => {
                    const toolCache = server.toolCache?.find((t) => t.name === toolName);
                    const canonicalName = `mcp.${server.id}.${toolName}`;
                    return (
                      <div key={toolName} className="rounded bg-bg-inset px-1.5 py-0.5 font-mono text-xs text-text-secondary">
                        <span className="flex items-center gap-1">
                          <span className="text-text-primary">{canonicalName}</span>
                          {toolCache?.annotations?.readOnlyHint && <span className="text-success" title="只读（服务端自报，仅供参考）">📖</span>}
                          {toolCache?.annotations?.destructiveHint && <span className="text-danger" title="破坏性（服务端自报，仅供参考）">⚠️</span>}
                          {toolCache?.annotations?.idempotentHint && <span className="text-accent" title="幂等（服务端自报，仅供参考）">🔁</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Expanded tool details with schema preview */}
              {isExpanded && server.toolCache && server.toolCache.length > 0 && (
                <div className="mt-2 space-y-2 border-t border-border-subtle pt-2">
                  <p className="text-xs font-medium text-text-secondary">工具详情（含 inputSchema 预览）</p>
                  {/* 功能真相裁决②：annotations 是 MCP server 自报的提示，可被伪造，
                      服务端已将其视为 advisory（destructive 才升 hard，未标注首次必人审）。
                      这里明确告知用户不能把这些徽章当作已核实的安全等级。 */}
                  <p className="flex items-start gap-1.5 rounded border border-warning/30 bg-warning-subtle px-2 py-1.5 text-[11px] leading-relaxed text-warning">
                    <TriangleAlert size={11} className="mt-0.5 shrink-0" />
                    <span>下方只读/破坏性/幂等标记来自 MCP Server <b>自报</b>，仅供参考、可被伪造。实际风险以本地审批策略为准：破坏性操作强制人工确认，未标注工具首次调用也需人审。</span>
                  </p>
                  <div className="space-y-1.5">
                    {server.toolCache.map((tool) => (
                      <div key={tool.name} className="rounded bg-bg-secondary p-2 text-xs">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-mono text-text-primary">{tool.name}</span>
                          <span className="flex items-center gap-0.5 text-[10px]" title="以下标记由 MCP Server 自报，仅供参考，实际审批以本地策略为准">
                            {tool.annotations?.readOnlyHint && <span className="px-1 py-0.5 rounded bg-success-subtle text-success">只读</span>}
                            {tool.annotations?.destructiveHint && <span className="px-1 py-0.5 rounded bg-danger-subtle text-danger">破坏性</span>}
                            {tool.annotations?.idempotentHint && <span className="px-1 py-0.5 rounded bg-accent-subtle text-accent">幂等</span>}
                          </span>
                        </div>
                        {tool.description && <p className="text-text-tertiary mb-1">{tool.description}</p>}
                        {renderToolSchemaPreview(tool)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {server.lastError && <p className="mt-1 text-xs text-danger flex items-center gap-1"><TriangleAlert size={10} />{server.lastError}</p>}
            </li>
          );
        })}
      </ul>

      {draft ? (
        <div className="space-y-2 rounded-md border border-border bg-bg-primary p-2.5">
          <Field label="名称">
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="my-server"
              className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 text-sm text-text-primary focus:border-accent"
            />
          </Field>
          <Field label="启动命令" hint="不允许 shell 元字符；以 spawn(shell:false) 执行">
            <input
              value={draft.command}
              onChange={(e) => setDraft({ ...draft, command: e.target.value })}
              placeholder="npx"
              className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 font-mono text-sm text-text-primary focus:border-accent"
            />
          </Field>
          <Field label="参数" hint="每行一个">
            <textarea
              value={draft.args}
              onChange={(e) => setDraft({ ...draft, args: e.target.value })}
              rows={2}
              placeholder={'-y\n@modelcontextprotocol/server-everything'}
              className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 font-mono text-sm text-text-primary focus:border-accent"
            />
          </Field>
          <Field label="环境变量" hint="JSON 对象；键名不得含 apiKey/token/secret 等">
            <input
              value={draft.env}
              onChange={(e) => setDraft({ ...draft, env: e.target.value })}
              placeholder='{"DEBUG":"1"}'
              className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 font-mono text-sm text-text-primary focus:border-accent"
            />
          </Field>
          {draftError && <p className="text-xs text-danger">{draftError}</p>}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleCreate()}
              className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-text-on-accent transition-colors duration-150 hover:bg-accent-hover"
            >
              添加
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setDraftError(null);
              }}
              className="rounded border border-border px-3 py-1.5 text-sm text-text-secondary transition-colors duration-150 hover:border-accent"
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setDraft({ ...EMPTY_DRAFT })}
          className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm text-text-secondary transition-colors duration-150 hover:border-accent hover:text-accent"
        >
          <Plus size={14} />
          添加 MCP Server
        </button>
      )}

      <p className="flex items-center gap-1.5 text-xs text-text-tertiary">
        <PlugZap size={12} />
        MCP 为 P1 能力：连接器界面已就绪，未连接不影响内置工具。
      </p>
    </div>
  );
}