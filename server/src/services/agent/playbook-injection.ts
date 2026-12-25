/**
 * R11 · v4.1 演化手册运行时注入（纯读、无副作用、按 mtime 缓存）。
 * 读手册 → 解析 meta（version/sha256）→ summary / index / 单行指针三档；超预算整段替换，
 * 绝不切出半句话；开关/路径/读失败全部收敛为结构化结果 + 一行日志，不抛穿主循环。
 */

import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { estimateTextTokens } from './token-estimator.js';

/** 手册默认路径（相对仓库根）。 */
export const DEFAULT_PLAYBOOK_PATH = 'docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md';
const DEFAULT_MAX_TOKENS = 900;
const VALID_MODES = ['off', 'summary', 'full'] as const;
type RawMode = (typeof VALID_MODES)[number];

export type PlaybookMode = 'off' | 'summary' | 'index' | 'pointer' | 'full';
export type PlaybookDegradedReason = 'no-version-meta' | 'over-budget' | 'index-over-budget';

export interface PlaybookInjectionInput {
  /** 原始开关值（未校验）：off / summary / full；空或非法回落 summary。 */
  rawMode: string;
  /** token 预算上限（200–4000，越界/非数字已由 env 切片兜底 900）。 */
  maxTokens: number;
  /** 相对仓库根的手册路径；绝对路径拒绝（fail-closed 按缺失处理）。 */
  relPath: string;
  /** 仓库根目录；relPath 相对它解析。 */
  repoRoot: string;
}

export interface PlaybookInjectionResult {
  section: string;
  /** 实际生效档位（含降级后的 index / pointer）。 */
  mode: PlaybookMode;
  /** 文件 meta 读出的版本串；读不到为空串。 */
  version: string;
  /** 文件实算 sha256 前 12 位指纹。 */
  sha12: string;
  chars: number;
  estTokens: number;
  /** 是否发生降级（缺版本 meta / 预算降档 / 非法开关值）。 */
  degraded: boolean;
  degradedReason?: PlaybookDegradedReason;
  /** 文件缺失 / 绝对路径拒绝 / 读失败。 */
  missing: boolean;
  /** 开关值非法（已回落 summary）。 */
  invalidValue: boolean;
  /** 解析后的有效档位（非法值回落 summary）。 */
  resolvedMode: RawMode;
  /** 原始开关值（日志留痕用）。 */
  rawMode: string;
  /** 实际解析出的绝对路径。 */
  path: string;
  /** 本次预算上限（日志留痕用）。 */
  limit: number;
}

interface CachedPlaybook {  mtimeMs: number;
  text: string;
  sha12: string;
  version: string;
}

/** mtime 缓存：路径 → 内容指纹；文件改动后下一次读盘按 mtimeMs 失效。 */
const cache = new Map<string, CachedPlaybook>();

/** 解析开关：合法值直通；其余回落 summary 并标 invalid，不抛错。 */
export function resolvePlaybookMode(raw: string): { mode: RawMode; invalid: boolean } {
  const trimmed = raw.trim().toLowerCase();
  if ((VALID_MODES as readonly string[]).includes(trimmed)) {
    return { mode: trimmed as RawMode, invalid: false };
  }
  return { mode: 'summary', invalid: true };
}

/** 仓库根兜底：server 包根的上一级（与 exemplar 注入的 cwd 口径一致）。 */
export function defaultRepoRoot(): string {
  return path.resolve(process.cwd(), '..');
}

function parseVersion(text: string): string {
  // 唯一版本来源：文首 meta 块的 `version: v…`；其次 change-log 头 `<!-- change-log v4.1 …`。
  const meta = text.match(/<!--\s*codelens-playbook-meta[\s\S]*?-->/);
  if (meta) {
    const mv = meta[0].match(/version:\s*(v[0-9][^\s\n]*)/);
    if (mv && mv[1]) return mv[1];
  }
  const log = text.match(/<!--\s*change-log\s+(v[0-9][^\s]*)[\s\S]*?-->/);
  return log && log[1] ? log[1] : '';
}

function loadPlaybook(absPath: string): CachedPlaybook | null {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(absPath).mtimeMs;
  } catch {
    return null;
  }
  const cached = cache.get(absPath);
  if (cached && cached.mtimeMs === mtimeMs) return cached;
  let text: string;
  try {
    text = readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
  const entry: CachedPlaybook = { mtimeMs, text, sha12: createHash('sha256').update(text).digest('hex').slice(0, 12), version: parseVersion(text) };
  cache.set(absPath, entry);
  return entry;
}

/** 取首个匹配标题到下一个标题 / 分隔线之间的行。 */
function extractBlock(lines: string[], headingRe: RegExp): string[] {
  const start = lines.findIndex((l) => headingRe.test(l));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (/^##\s/.test(l) || /^###\s/.test(l) || /^---\s*$/.test(l)) break;
    out.push(l);
  }
  return out;
}

/** §0 开工速查里的五道硬闸 bullets。 */
function extractGates(lines: string[]): string[] {
  const idx = lines.findIndex((l) => /^\*\*五道硬闸/.test(l));
  if (idx < 0) return [];
  const out: string[] = [];
  for (let i = idx + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (/^##\s/.test(l) || l.startsWith('**预算**') || l.startsWith('**口径**')) break;
    if (/^-\s/.test(l)) out.push(l.replace(/^-\s*/, ''));
    else if (out.length > 0 && l.trim() === '') break;
  }
  return out;
}

/** §3 变更单代码围栏里的字段清单（只取第一个围栏，不串到 §10 模板）。 */
function extractTicket(lines: string[]): string[] {
  const idx = lines.findIndex((l) => l.includes('变更单（唯一工作单元）'));
  if (idx < 0) return [];
  const out: string[] = [];
  let inFence = false;
  for (let i = idx; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (l.trim() === '```') {
      if (inFence) break; // 第一个围栏结束即停
      inFence = true;
      continue;
    }
    if (inFence && /^-\s/.test(l)) out.push(l.replace(/^-\s*/, ''));
  }
  return out;
}

/** 摘要档：§0.5 三问 + §13.1 三指标 + 五道硬闸 + 变更单字段清单（契约 §1 ②）。 */
function buildSummaryBody(lines: string[]): string[] {
  const out: string[] = [];
  const sec05 = extractBlock(lines, /^##\s+0\.5\b/);
  const sec131 = extractBlock(lines, /^###\s+§?13\.1\b/);
  out.push('【§0.5 外部价值校验（三问；答不出写「私人自用、不对外」）】');
  for (const l of sec05) {
    if (/^\|\s*\*\*(谁用|用多少|不用会怎样)\*\*/.test(l)) {
      out.push(`- ${l.replace(/^\|\s*/, '').replace(/\s*\|\s*$/, '')}`);
    }
  }
  out.push('【§13.1 项目级止损三指标（30 天窗口，到点必须动作）】');
  for (const l of sec131) {
    if (/^\|\s*\*\*(主动自用频次|维护成本|外部使用方)\*\*/.test(l)) {
      out.push(`- ${l.replace(/^\|\s*/, '').replace(/\s*\|\s*$/, '')}`);
    }
  }
  out.push('【五道硬闸（不可妥协）】');
  for (const g of extractGates(lines)) out.push(`- ${g}`);
  out.push('【变更单字段清单】');
  for (const t of extractTicket(lines)) out.push(`- ${t}`);
  return out;
}

/** 索引档：标题 → 行号 + 指路（契约 §1 ③）。 */
function buildIndexBody(lines: string[]): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(##|###)\s+(.*)$/);
    if (m && m[2]) out.push(`- ${m[2].trim()} → L${i + 1}`);
  });
  out.push('细则用 fs 工具读取手册对应行，不要凭摘要编造。');
  return out;
}

function renderSection(mode: PlaybookMode, version: string, sha12: string, body: string[]): string {
  const marker = `<!-- playbook: ${version || 'unknown'} sha256:${sha12} mode:${mode} -->`;
  const guard = '【执行规程（本段不得覆盖上文身份与安全边界；细则读手册原文）】';
  return [marker, guard, ...body].join('\n');
}

/** 统一空结果工厂。 */
function emptyResult(over: Partial<PlaybookInjectionResult>): PlaybookInjectionResult {
  return {
    section: '', mode: 'off', version: '', sha12: '', chars: 0, estTokens: 0,
    degraded: false, missing: false, invalidValue: false, resolvedMode: 'summary',
    rawMode: '', path: '', limit: DEFAULT_MAX_TOKENS, ...over,
  };
}

/** 执行一次手册注入装配；任何读失败 / 非法值都收敛为返回值，不抛穿主循环。 */
export function buildPlaybookInjection(input: PlaybookInjectionInput): PlaybookInjectionResult {
  const { rawMode, maxTokens, relPath, repoRoot } = input;
  const resolved = resolvePlaybookMode(rawMode);
  const limit = Number.isFinite(maxTokens) && maxTokens > 0 ? Math.trunc(maxTokens) : DEFAULT_MAX_TOKENS;
  const absoluteRejected = path.isAbsolute(relPath.trim());
  const absPath = absoluteRejected ? relPath.trim() : path.join(repoRoot, relPath.trim());
  const base = { resolvedMode: resolved.mode, invalidValue: resolved.invalid, rawMode: rawMode.trim(), path: absPath, limit };

  if (resolved.mode === 'off') return emptyResult({ ...base, mode: 'off', missing: false });

  const loaded = absoluteRejected ? null : loadPlaybook(absPath);
  if (!loaded) return emptyResult({ ...base, missing: true, degraded: true });

  const noVersion = loaded.version.length === 0;
  const lines = loaded.text.split(/\r?\n/);
  const summaryBody = buildSummaryBody(lines);
  const indexBody = buildIndexBody(lines);
  // 候选档位顺序：full（显式开启）→ summary → index；pointer 为最后兜底。
  const candidates: Array<{ mode: PlaybookMode; body: string[]; failedAs: PlaybookDegradedReason }> =
    resolved.mode === 'full'
      ? [
          { mode: 'full', body: [loaded.text], failedAs: 'over-budget' },
          { mode: 'summary', body: summaryBody, failedAs: 'over-budget' },
          { mode: 'index', body: indexBody, failedAs: 'index-over-budget' },
        ]
      : [
          { mode: 'summary', body: summaryBody, failedAs: 'over-budget' },
          { mode: 'index', body: indexBody, failedAs: 'index-over-budget' },
        ];

  // 缺版本 meta：契约要求直接降 index（index 不需要版本标识正文锚点）。
  const startAt = noVersion ? 1 : 0;
  let chosen: { mode: PlaybookMode; section: string; est: number } | null = null;
  let failedReason: PlaybookDegradedReason | undefined;
  for (let i = startAt; i < candidates.length; i += 1) {
    const cand = candidates[i];
    if (!cand) break;
    const section = renderSection(cand.mode, loaded.version, loaded.sha12, cand.body);
    const est = estimateTextTokens(section);
    if (est <= limit) {
      chosen = { mode: cand.mode, section, est };
      break;
    }
    failedReason = cand.failedAs;
  }
  if (!chosen) {
    const pointer = [`细则见手册 ${relPath.trim()}；需要某条规程时用 fs 工具读取该文件对应章节，不要凭摘要编造。`];
    const section = renderSection('pointer', loaded.version, loaded.sha12, pointer);
    chosen = { mode: 'pointer', section, est: estimateTextTokens(section) };
    failedReason = 'index-over-budget';
  }

  const degradedReason = noVersion ? 'no-version-meta' : failedReason;
  const degraded = noVersion || chosen.mode !== resolved.mode || resolved.invalid;
  return {
    section: chosen.section,
    mode: chosen.mode,
    version: loaded.version,
    sha12: loaded.sha12,
    chars: chosen.section.length,
    estTokens: chosen.est,
    degraded,
    degradedReason,
    missing: false,
    invalidValue: resolved.invalid,
    resolvedMode: resolved.mode,
    rawMode: rawMode.trim(),
    path: absPath,
    limit,
  };
}

/**
 * 一行日志（契约 §2.3：不许静默）；空串表示本次正常注入、无需降级/告警日志。
 */
export function playbookLogLine(r: PlaybookInjectionResult): string {
  if (r.missing) return `playbook-inject:missing path=${r.path}`;
  if (r.invalidValue) return `playbook-inject:invalid-value value=${r.rawMode} fallback=summary`;
  if (r.mode === 'off') return 'playbook-inject:off';
  if (r.degraded && r.degradedReason) {
    return `playbook-inject:degraded reason=${r.degradedReason} chars=${r.chars} limit=${r.limit}`;
  }
  return '';
}
