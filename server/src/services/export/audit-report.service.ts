/**
 * T-13 任务审计报告导出服务（纯函数，无 I/O）。
 *
 * 共享契约（Review-A 服务端 / Review-B 客户端与 Vitest 判据）：
 *  - redactSecrets：凭证与绝对路径脱敏，返回替换次数
 *  - renderAuditReportMd：固定 5 个二级标题段 + 安全围栏 + 长度上限
 *  - renderAuditReportJson：脱敏后仍是合法 JSON
 *  - buildAuditExport：文件名净化 + 内容 + 脱敏计数
 *
 * 复用 markdown-export.service.ts 的安全原语（不修改该文件）。
 */

import { fencedBlock, sanitizeFilenamePart, safeParseJson, truncateBlock } from './markdown-export.service.js';

export interface AuditExportInput {
  runId: string;
  report: unknown;       // run 汇报卡（含质量评分等）
  budget: unknown;
  cost: unknown;
  stages: unknown[];
  approvals: unknown[];
  files: unknown[];
  steps: unknown[];
}
export interface RedactionResult { text: string; count: number; degraded?: boolean; }

const REDACTED = '<已脱敏>';
const REDACTED_PATH = '<绝对路径>';
const CORRUPT_JSON_NOTE = '⚠ [损坏 JSON，已降级为占位]';

/** 单块 / 整篇字符上限，防止超大 run 产出无界响应体。 */
const MAX_BLOCK_CHARS = 8_000;
const MAX_DOC_CHARS = 100_000;

/**
 * 顺序敏感：先替换具体凭证，再替换绝对路径，最后处理 key=value 形式；
 * value 字符类排除 < >，从而不会把已插入的占位符二次计数。
 */
const SK_KEY_RE = /sk-[A-Za-z0-9_-]{4,}/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]{4,}/g;
// 路径字符允许 Windows 反斜杠，但不允许「反斜杠 + 引号」，
// 否则 JSON 字符串结尾的 \" 会被吞掉半个转义导致 JSON.parse 失败。
const UNIX_PATH_RE = /\/(?:Users|home|var|tmp|workspace|etc|opt|root|srv|mnt|usr|AppData)(?:\\(?!["'`])|[^\s"'\\`<>)\],;}])+/g;
const WIN_PATH_RE = /[A-Za-z]:\\(?:\\(?!["'`])|[^\s"'\\`<>)\],;}])+/g;
const UNC_PATH_RE = /\\\\(?:\\(?!["'`])|[^\s"'\\`<>)\],;}])+/g;
// 兼容裸键值、带引号的 JSON 键，以及被 JSON 转义过的嵌套引号。
const KV_RE = /(?:api[_-]?key|secret|token|password|authorization)(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?[^\s\\"',;}<>]+/gi;
/** 无键名前缀但形态明显的凭证字面量（leetspeak / 常见 token 前缀）。 */
const CREDENTIAL_LITERAL_RE = /(?:s3cr3t|p@ssw0rd|tok_|AKIA)[A-Za-z0-9_@.\-]{4,}/gi;

export function redactSecrets(input: string): RedactionResult {
  let text = typeof input === 'string' ? input : '';
  let count = 0;
  const apply = (re: RegExp, replacement: string): void => {
    text = text.replace(re, (match) => {
      if (match !== replacement) count += 1;
      return replacement;
    });
  };
  apply(SK_KEY_RE, REDACTED);
  apply(BEARER_RE, REDACTED);
  apply(UNIX_PATH_RE, REDACTED_PATH);
  apply(WIN_PATH_RE, REDACTED_PATH);
  apply(UNC_PATH_RE, REDACTED_PATH);
  apply(KV_RE, REDACTED);
  apply(CREDENTIAL_LITERAL_RE, REDACTED);
  return { text, count };
}

const AUDIT_HEADINGS = [
  '## 1. 工具调用',
  '## 2. 审批记录',
  '## 3. 文件变更',
  '## 4. 运行证据',
  '## 5. 质量评分',
] as const;

/** 围栏感知：仅转义围栏外的 `## ` 行，保证 5 段标题不被内容伪造、围栏内原文不被破坏。 */
function guardHeadings(doc: string): string {
  const allowed = new Set<string>(AUDIT_HEADINGS);
  const used = new Set<string>();
  let fence = 0;
  return doc
    .split('\n')
    .map((line) => {
      const ticks = /^(`{3,})/.exec(line)?.[1];
      if (ticks) {
        if (fence === 0) fence = ticks.length;
        else if (ticks.length >= fence) fence = 0;
        return line;
      }
      if (fence > 0 || !line.startsWith('## ')) return line;
      const key = line.trim();
      if (allowed.has(key) && !used.has(key)) {
        used.add(key);
        return line;
      }
      return `\\${line}`;
    })
    .join('\n');
}

function safeJson(value: unknown, pretty: boolean): string {
  try {
    return JSON.stringify(value, null, pretty ? 2 : undefined) ?? '';
  } catch {
    return '';
  }
}

/** 结构化字段一律进安全围栏；损坏 JSON 字符串降级为占位，绝不抛错。 */
function formatField(value: unknown, maxChars: number = MAX_BLOCK_CHARS): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const parsed = safeParseJson(trimmed);
      if (parsed === null) return CORRUPT_JSON_NOTE;
      const json = safeJson(parsed, true);
      return json ? fencedBlock(truncateBlock(json, maxChars), 'json') : CORRUPT_JSON_NOTE;
    }
    return fencedBlock(truncateBlock(value, maxChars), 'text');
  }
  const json = safeJson(value, true);
  return json ? fencedBlock(truncateBlock(json, maxChars), 'json') : CORRUPT_JSON_NOTE;
}

function oneLine(value: unknown, maxChars = 80): string {
  return String(value ?? '').replace(/[\r\n]/g, ' ').slice(0, maxChars);
}

function summaryOf(item: unknown): string {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return '';
  const rec = item as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ['step', 'status', 'name', 'tool', 'path', 'operation', 'decision', 'action', 'id']) {
    const v = rec[key];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      parts.push(`${key}=${oneLine(v)}`);
      if (parts.length >= 3) break;
    }
  }
  return parts.length ? `（${parts.join(' · ')}）` : '';
}

function renderEntries(items: unknown[], emptyLabel: string): string[] {
  if (!Array.isArray(items) || items.length === 0) return [`- ${emptyLabel}`, ''];
  const out: string[] = [];
  items.forEach((item, idx) => {
    out.push(`- 条目 ${idx + 1}${summaryOf(item)}`);
    out.push(formatField(item));
    out.push('');
  });
  return out;
}

function renderMd(audit: AuditExportInput): RedactionResult {
  const out: string[] = ['# 任务审计报告', '', `- Run ID: ${oneLine(audit.runId, 200)}`, ''];

  out.push(AUDIT_HEADINGS[0], '');
  out.push(...renderEntries(audit.steps, '无工具调用记录'));
  out.push(AUDIT_HEADINGS[1], '');
  out.push(...renderEntries(audit.approvals, '无审批记录'));
  out.push(AUDIT_HEADINGS[2], '');
  out.push(...renderEntries(audit.files, '无文件变更'));
  out.push(AUDIT_HEADINGS[3], '');
  out.push('**阶段 (stages)**', '');
  out.push(...renderEntries(audit.stages, '无阶段记录'));
  out.push('**预算 (budget)**', '', formatField(audit.budget, 4_000), '');
  out.push('**成本 (cost)**', '', formatField(audit.cost, 4_000), '');
  out.push(AUDIT_HEADINGS[4], '');
  out.push(formatField(audit.report), '');

  const redacted = redactSecrets(guardHeadings(out.join('\n')));
  if (redacted.text.length > MAX_DOC_CHARS) {
    const note = `\n\n…[已截断]（文档超过 ${MAX_DOC_CHARS} 字符上限）`;
    let clipped = redacted.text.slice(0, MAX_DOC_CHARS - note.length);
    const unclosed = unclosedFence(clipped);
    if (unclosed) clipped += `\n${unclosed}\n`;
    return { text: clipped + note, count: redacted.count };
  }
  return redacted;
}

/** 截断点若落在代码围栏内，返回需补上的闭合围栏；已闭合（偶数围栏）返回 null。 */
function unclosedFence(text: string): string | null {
  let fence = 0;
  for (const line of text.split('\n')) {
    const ticks = /^(`{3,})/.exec(line)?.[1];
    if (!ticks) continue;
    if (fence === 0) fence = ticks.length;
    else if (ticks.length >= fence) fence = 0;
  }
  return fence > 0 ? '`'.repeat(fence) : null;
}

function normalizeArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** JSON 导出降级占位：显式标 degraded，避免「导出成功但内容被静默清空」。 */
function degradedJsonFallback(runId: unknown): string {
  return safeJson({
    runId: oneLine(runId, 200),
    degraded: true,
    note: '脱敏后 JSON 结构损坏，已降级为占位对象（明细字段未包含）',
    report: null, budget: null, cost: null, stages: [], approvals: [], files: [], steps: [],
  }, false) || '{"degraded":true}';
}

function renderJson(audit: AuditExportInput): RedactionResult {
  const payload = {
    runId: audit.runId,
    report: audit.report ?? null,
    budget: audit.budget ?? null,
    cost: audit.cost ?? null,
    stages: normalizeArray(audit.stages),
    approvals: normalizeArray(audit.approvals),
    files: normalizeArray(audit.files),
    steps: normalizeArray(audit.steps),
  };
  const raw = safeJson(payload, false);
  if (!raw) {
    return { text: degradedJsonFallback(audit.runId), count: 0, degraded: true };
  }
  const redacted = redactSecrets(raw);
  try {
    JSON.parse(redacted.text);
    return redacted;
  } catch {
    // 脱敏极端情况下若破坏 JSON，降级为显式标记 degraded 的占位对象。
    const fallback = redactSecrets(degradedJsonFallback(audit.runId));
    try {
      JSON.parse(fallback.text);
      return { text: fallback.text, count: redacted.count + fallback.count, degraded: true };
    } catch {
      return { text: '{"degraded":true}', count: redacted.count, degraded: true };
    }
  }
}

export function renderAuditReportMd(audit: AuditExportInput): string {
  return renderMd(audit).text;
}

export function renderAuditReportJson(audit: AuditExportInput): string {
  return renderJson(audit).text;
}

export function buildAuditExport(
  audit: AuditExportInput,
  format: 'md' | 'json',
): { filename: string; content: string; redactionCount: number; degraded: boolean } {
  const result = format === 'json' ? renderJson(audit) : renderMd(audit);
  const runPart = sanitizeFilenamePart(oneLine(audit.runId ?? '', 200))
    .replace(/\.\./g, '_')
    .slice(0, 40);
  return {
    filename: `codelens-audit-${runPart}.${format}`,
    content: result.text,
    redactionCount: result.count,
    degraded: result.degraded === true,
  };
}
