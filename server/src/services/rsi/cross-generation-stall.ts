/**
 * P2′ 零进展停止模块
 *
 * 职责：
 *   1. 失败签名规范化（见 ./cross-generation-stall.signature.js）
 *   2. 连续两轮停止判定（同签名 / 零有效 diff / 零新增证据）
 *   3. 首轮总是 continue，不误停
 *
 * 硬约束：strict 无 any；import 用 .js；不改动 P0′/P1′ 文件。
 * 拆分说明（结构棘轮：单文件 ≤300 行）：类型 → .types.js；签名规范化 → .signature.js；
 * 下游 `from './cross-generation-stall.js'` 无需改动（原样 re-export）。
 */

import type { GenerationEvidence } from './cross-generation-contract.js';
import { normalizeFailureSignature } from './cross-generation-stall.signature.js';
import type { DiffInput, EvidenceSnapshot, GenerationRecord, StallVerdict } from './cross-generation-stall.types.js';

export * from './cross-generation-stall.types.js';
export { normalizeFailureSignature } from './cross-generation-stall.signature.js';

// ---------------------------------------------------------------------------
// 轮2 辅助：零有效 diff 判定
// ---------------------------------------------------------------------------

/**
 * 判断 diff 文本是否为零有效变更。
 *
 * 零有效 diff 定义（判据口径，三种情形互不等价但后果相同）：
 *   - 仅注释变化（行注释、单行块注释、跨行块注释）
 *   - 仅空白变化（空格、tab、空行、缩进）
 *   - diff 文本为空 / 只有文件头 / 没有任何 +/- 行
 *
 * 实现策略：把 `-` 侧与 `+` 侧**分别**规范化（剥注释 + 去空白）后比较两侧是否相等，
 * 相等即零有效 diff。旧实现把两侧拼成一个串再判空，等价于「只有两侧都被剥成空串
 * 才算零变更」，于是缩进变化与跨行注释变化都被误判成有效变更（R1-L1/R1-L2）。
 */
export function isZeroEffectiveDiff(diff: DiffInput): boolean {
  const { diffText } = diff;

  if (diffText.trim().length === 0) {
    return true;
  }

  // 提取 unified diff 中的实际变更行（+/- 开头，排除 +++/--- 文件头）
  const removed: string[] = [];
  const added: string[] = [];
  for (const line of diffText.split('\n')) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('+++') || trimmed.startsWith('---')) {
      continue;
    }
    if (trimmed.startsWith('+')) {
      added.push(trimmed.slice(1));
    } else if (trimmed.startsWith('-')) {
      removed.push(trimmed.slice(1));
    }
  }

  // 没有任何 +/- 行（空文本、仅文件头、纯空白）→ 零有效 diff
  if (removed.length === 0 && added.length === 0) {
    return true;
  }

  return normalizeSide(removed) === normalizeSide(added);
}

/**
 * 一侧变更行的规范化：整侧剥注释（可跨行）后去掉所有空白。
 * 两侧规范化结果相等 ⇒ 本次 diff 只动了注释和/或空白。
 */
function normalizeSide(lines: readonly string[]): string {
  return stripComments(lines.join('\n')).replace(/\s+/g, '');
}

/**
 * 剥离注释；字符串字面量内的 `//`、`/*` 不算注释。
 *
 * 三个必须同时成立的条件（任一缺失都会造出新的漏判）：
 *   1. 跨行块注释必须能剥 —— 整侧文本一起扫，`/*` 与 `*\/` 分处两行也成立；
 *   2. 必须字符串感知 —— `"http://a"` 里的 `//` 不是注释，URL 改动是真变更；
 *   3. 未闭合块注释吞到结尾 —— 与 JS 解析器一致，避免把注释体当代码。
 */
function stripComments(text: string): string {
  let out = '';
  let quote: '"' | "'" | '`' | null = null;
  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    const next = text.charAt(index + 1);

    if (quote !== null) {
      out += char;
      if (char === '\\') {
        out += next;
        index += 2;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      index += 1;
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      out += char;
      index += 1;
      continue;
    }
    if (char === '/' && next === '/') {
      const newline = text.indexOf('\n', index);
      if (newline < 0) {
        break;
      }
      index = newline; // 保留换行，空白稍后统一去除
      continue;
    }
    if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) {
        break;
      }
      index = end + 2;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 轮2 辅助：零新增证据判定
// ---------------------------------------------------------------------------

/**
 * 判断两代证据是否完全相同（零新增证据）。
 * 比较维度：level + artifactHash。
 */
export function isZeroNewEvidence(
  prev: EvidenceSnapshot,
  curr: EvidenceSnapshot,
): boolean {
  return prev.level === curr.level && prev.artifactHash === curr.artifactHash;
}

// ---------------------------------------------------------------------------
// 轮2：停止判定
// ---------------------------------------------------------------------------

/**
 * 评估当前代是否应停止（零进展停止）。
 *
 * @param history 历史记录数组，索引 0 为第一代；最后一代为当前代。
 *                数组长度 >= 1。长度为 1 时为首轮，总是 continue。
 * @returns StallVerdict
 */
export function evaluateStall(history: readonly GenerationRecord[]): StallVerdict {
  // 首轮总是 continue
  if (history.length <= 1) {
    return {
      stopped: false,
      reason: 'none',
      detail: '首轮，无历史可比较，继续。',
      evidenceChain: [],
      crossGenerationVerdict: 'undecidable',
    };
  }

  const currIdx = history.length - 1;
  const prevIdx = currIdx - 1;
  const curr = history[currIdx] as GenerationRecord;
  const prev = history[prevIdx] as GenerationRecord;

  // --- 判定 1：连续两轮相同失败签名 ---
  if (curr.failure !== undefined && prev.failure !== undefined) {
    const currSig = normalizeFailureSignature(curr.failure);
    const prevSig = normalizeFailureSignature(prev.failure);
    if (currSig === prevSig) {
      return {
        stopped: true,
        reason: 'signature_repeated',
        detail: `连续两轮失败签名相同（第 ${prevIdx} 代与第 ${currIdx} 代）：${currSig.slice(0, 120)}`,
        evidenceChain: [prevIdx, currIdx],
        crossGenerationVerdict: 'not_improved',
      };
    }
  }

  // --- 判定 2：零有效 diff ---
  if (curr.diff !== undefined) {
    if (isZeroEffectiveDiff(curr.diff)) {
      return {
        stopped: true,
        reason: 'zero_diff',
        detail: `第 ${currIdx} 代 diff 仅含注释/空白变化，零有效 diff。`,
        evidenceChain: [currIdx],
        crossGenerationVerdict: 'not_improved',
      };
    }
  }

  // --- 判定 3：零新增证据 ---
  if (curr.evidence !== undefined && prev.evidence !== undefined) {
    if (isZeroNewEvidence(prev.evidence, curr.evidence)) {
      return {
        stopped: true,
        reason: 'zero_evidence',
        detail: `第 ${prevIdx} 代与第 ${currIdx} 代证据 level 与 artifactHash 完全相同，零新增证据。`,
        evidenceChain: [prevIdx, currIdx],
        crossGenerationVerdict: 'not_improved',
      };
    }
  }

  // --- 无停止条件命中 ---
  return {
    stopped: false,
    reason: 'none',
    detail: '未命中任何零进展停止条件，继续。',
    evidenceChain: [],
    crossGenerationVerdict: 'undecidable',
  };
}

// ---------------------------------------------------------------------------
// 便捷工厂：从 GenerationEvidence 构造 EvidenceSnapshot
// ---------------------------------------------------------------------------

/**
 * 从 P0′ GenerationEvidence 提取 EvidenceSnapshot。
 * artifactHash 优先取 landedFilesHash，其次 runtimeEvidenceHash。
 */
export function evidenceSnapshotFromGenerationEvidence(
  evidence: GenerationEvidence,
): EvidenceSnapshot {
  const artifactHash = evidence.landedFilesHash ?? evidence.runtimeEvidenceHash;
  return {
    level: evidence.level,
    ...(artifactHash !== undefined ? { artifactHash } : {}),
  };
}

