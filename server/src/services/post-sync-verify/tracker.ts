/**
 * post-sync-verify 组件未完成项追踪器。
 *
 * 5 类未完成项逐项追踪：
 *   未 promote 候选 → 核查 server/candidates/ 下候选文件存在性，记录待授权状态与落地前置条件
 *   降级观察项 → 逐条记录判定结论与处理状态，编号缺号→备注"编号缺号：D-XX"
 *   环境遗留 → 记录 Node 版本漂移与 GOROOT 冲突当前状态/缓解措施/是否需宿主侧处理
 *   派单顽疾 → 记录已缓解措施与根治状态（A-16 是否落地）
 *   合并缺口 → 记录合并完成状态与提交号
 *
 * 状态严格四值（待授权/待排期/待确认/已缓解未根治），与报告一致不得擅自变更。
 * 追踪编号格式为 D-XX 或候选名，与同步结果报告一致。
 *
 * R6-C15（空转#5）：不再使用 process.cwd()——追踪统一消费 ctx.sandboxRoot，
 * 经 resolveRepoRoot 归一化为仓库根后再定位 server/candidates/。
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveRepoRoot } from './repo-layout.js';
import type { CheckerContext, UncompletedItem, TrackingItem, TrackingStatus } from './types.js';

/** candidates 目录（相对仓库根，经 resolveRepoRoot 归一化后寻址）。 */
const CANDIDATES_DIR = path.join('server', 'candidates');

/** 从 rawText 中提取候选文件名（如 a121-monotonic-accept.candidate.ts）。 */
function extractCandidateNames(rawText: string): string[] {
  const names: string[] = [];
  const re = /`([a-zA-Z0-9][\w.-]*\.candidate\.ts)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawText)) !== null) {
    names.push(m[1]!);
  }
  return names;
}

/** 从 rawText 中提取 D-XX 编号序列。 */
function extractDNumbers(rawText: string): number[] {
  const numbers: number[] = [];
  const re = /D-(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawText)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > 0) numbers.push(n);
  }
  return numbers;
}

/** 格式化 D-XX 编号。 */
function formatD(n: number): string {
  return `D-${String(n).padStart(2, '0')}`;
}

/** 追踪未 promote 候选类（三态归因：全存在 / 有缺失 / 未解析到候选名）。 */
function trackUnpromoteCandidates(item: UncompletedItem, sandboxRoot: string): TrackingItem {
  const candidateNames = extractCandidateNames(item.rawText);
  const candidatesDir = path.join(resolveRepoRoot(sandboxRoot), CANDIDATES_DIR);
  const missing = candidateNames.filter((name) => !existsSync(path.join(candidatesDir, name)));
  // 状态严格四值（待授权/待排期/待确认/已缓解未根治）；文件不在时仍记"待授权"，
  // 异常信息落入阻塞原因（对齐 spec §6.3 + 任务 5.1 完成标准"四值之一"）。
  const status: TrackingStatus = '待授权';
  // 第三态：报告没写候选文件名 = 解析失败，不能报成「文件缺失」（归因错误）。
  const 追踪编号 = candidateNames.length > 0 ? candidateNames.join(', ') : '未promote候选（未解析）';
  const 落地前置条件 = extractLandingPrecondition(item.rawText);
  const 阻塞原因 = candidateNames.length === 0
    ? '报告未提供候选文件名'
    : missing.length === 0
      ? '无'
      : `文件未在 candidates/ 目录找到: ${missing.join(', ')}`;
  return {
    追踪编号,
    当前状态: status,
    落地前置条件,
    阻塞原因,
    红线约束标识: '是',
  };
}

/** 追踪降级观察项类（R7·R6-NEW-2：落地前置条件从 rawText 提取，对齐 R6-C17 口径）。 */
function trackDegradedObservations(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '降级观察项';
  // D-11~D-16 是范围，检查是否缺号
  const gaps = findGapsInRange(numbers, 11, 16);
  const 落地前置条件 = extractLabeledValue(item.rawText, ['落地前置条件', '前置条件']) ?? NOT_PROVIDED;
  const 阻塞原因 = gaps.length > 0 ? `编号缺号：${gaps.map(formatD).join('、')}` : '无';
  return {
    追踪编号,
    当前状态: '待排期',
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 状态四值白名单（rawText 解析时的合法取值）。 */
const TRACKING_STATUSES: readonly TrackingStatus[] = ['待授权', '待排期', '待确认', '已缓解未根治'];

/** rawText 无信息时的降级文案（不臆造业务结论）。 */
const NOT_PROVIDED = '报告未提供';

/** 从 rawText 提取状态（命中四值之一）；未命中返回 undefined（由调用方降级）。 */
function extractStatus(rawText: string): TrackingStatus | undefined {
  for (const s of TRACKING_STATUSES) {
    if (rawText.includes(s)) return s;
  }
  return undefined;
}

/**
 * 从 rawText 提取「标签：值」形式的字段（取到行尾或表格竖线为止）。
 * 例：`阻塞原因：Node 版本漂移` → `Node 版本漂移`。
 */
function extractLabeledValue(rawText: string, labels: readonly string[]): string | undefined {
  for (const label of labels) {
    const idx = rawText.indexOf(label);
    if (idx === -1) continue;
    const rest = rawText.slice(idx + label.length);
    const m = rest.match(/^\s*[：:]\s*([^\n|]+)/);
    const value = m ? m[1]!.trim() : '';
    if (value !== '') return value;
  }
  return undefined;
}

/** 追踪环境遗留类（状态/前置/阻塞全部从 rawText 提取，无信息降级待确认）。 */
function trackEnvironmentLegacy(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '环境遗留';
  const 当前状态: TrackingStatus = extractStatus(item.rawText) ?? '待确认';
  const 落地前置条件 = extractLabeledValue(item.rawText, ['落地前置条件', '前置条件']) ?? NOT_PROVIDED;
  const 阻塞原因 = extractLabeledValue(item.rawText, ['阻塞原因']) ?? NOT_PROVIDED;
  return {
    追踪编号,
    当前状态,
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 追踪派单顽疾类（状态/前置/阻塞从 rawText 提取，D 编号保留 rawText 解析）。 */
function trackDispatchStubborn(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '派单顽疾';
  const 当前状态: TrackingStatus = extractStatus(item.rawText) ?? '待确认';
  const 落地前置条件 = extractLabeledValue(item.rawText, ['落地前置条件', '前置条件']) ?? NOT_PROVIDED;
  const 阻塞原因 = extractLabeledValue(item.rawText, ['阻塞原因']) ?? NOT_PROVIDED;
  return {
    追踪编号,
    当前状态,
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 追踪合并缺口类（状态/前置/阻塞从 rawText 提取，不再硬编码 D-47）。 */
function trackMergeGap(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '合并缺口';
  const 当前状态: TrackingStatus = extractStatus(item.rawText) ?? '待确认';
  const 落地前置条件 = extractLabeledValue(item.rawText, ['落地前置条件', '前置条件']) ?? NOT_PROVIDED;
  const 阻塞原因 = extractLabeledValue(item.rawText, ['阻塞原因']) ?? NOT_PROVIDED;
  return {
    追踪编号,
    当前状态,
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 从 rawText 中提取落地前置条件（取反引号内的描述段或默认描述）。 */
function extractLandingPrecondition(rawText: string): string {
  // 尝试取 "落地前置" 列内容
  const idx = rawText.indexOf('落地前置');
  if (idx !== -1) {
    const seg = rawText.slice(idx, idx + 200);
    const m = seg.match(/`([^`]+)`/);
    if (m) return m[1]!;
  }
  return '需单独授权 promote 到 CI';
}

/** 检查编号在 [lo, hi] 范围内的缺号。 */
function findGapsInRange(numbers: readonly number[], lo: number, hi: number): number[] {
  const present = new Set(numbers);
  const gaps: number[] = [];
  for (let i = lo; i <= hi; i++) {
    if (!present.has(i)) gaps.push(i);
  }
  return gaps;
}

/**
 * 未完成项追踪器。5 类未完成项逐项追踪。
 *
 * @param items 未完成项清单（来自解析器）
 * @param ctx 检查器上下文（R6-C15：统一消费 ctx.sandboxRoot，不读 process.cwd()）
 * @returns TrackingItem[]（每条 1 项，5 类各 1 条）
 */
export function trackUncompleted(
  items: readonly UncompletedItem[],
  ctx: Pick<CheckerContext, 'sandboxRoot'>,
): readonly TrackingItem[] {
  const records: TrackingItem[] = [];
  for (const item of items) {
    switch (item.category) {
      case '未promote候选':
        records.push(trackUnpromoteCandidates(item, ctx.sandboxRoot));
        break;
      case '降级观察项':
        records.push(trackDegradedObservations(item));
        break;
      case '环境遗留':
        records.push(trackEnvironmentLegacy(item));
        break;
      case '派单顽疾':
        records.push(trackDispatchStubborn(item));
        break;
      case '合并缺口':
        records.push(trackMergeGap(item));
        break;
      default:
        // 未知类别：标记待确认，不擅自变更状态
        records.push({
          追踪编号: item.category,
          当前状态: '待确认',
          落地前置条件: '未知类别',
          阻塞原因: '无',
          红线约束标识: '否',
        });
    }
  }
  return records;
}