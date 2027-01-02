/**
 * rsi-bridge 的 krsi 输出解析纯函数（R149-B3 自 rsi-bridge.service.ts 抽出；函数体零改写）。
 * 导出名与签名不变：averageVerdicts / extractMetrics 仍由 rsi-bridge.service.ts 同名 re-export。
 */
import type { CriterionVerdict } from '../judge/types.js';
import type { RsiBridgeResult, RsiVerdictState } from './rsi-bridge.types.js';

export function parseExitCode(code: number | null): RsiVerdictState {
  switch (code) {
    case 0: return 'improved';
    case 1: return 'not_improved';
    case 2: return 'refused';
    case 3: return 'undecidable';
    default: return 'error'; // null / 其他数字
  }
}

/**
 * 多样本判决均值（纯函数，供单测钉死）。
 *
 * 只对**当前这一轮**已有的判据求均值：老采样里多出来的判据不引入，
 * 避免"上一轮跑过深判、这一轮没跑"就把测量口径偷偷改宽。
 *
 * status 取最坏：任一次 fail 就是 fail（一次没做成不能靠均值洗掉）；
 * 全 unexec 才算 unexec。score 取算术平均并保留 3 位小数。
 */
export function averageVerdicts(sampleSets: CriterionVerdict[][]): CriterionVerdict[] {
  const current = sampleSets[sampleSets.length - 1] ?? [];
  if (sampleSets.length <= 1) return current;

  const agg = new Map<string, { statuses: CriterionVerdict['status'][]; scores: number[] }>();
  for (const set of sampleSets) {
    for (const v of set) {
      let a = agg.get(v.criterion);
      if (!a) {
        a = { statuses: [], scores: [] };
        agg.set(v.criterion, a);
      }
      a.statuses.push(v.status);
      if (typeof v.score === 'number' && Number.isFinite(v.score)) a.scores.push(v.score);
    }
  }

  return current.map((v) => {
    const a = agg.get(v.criterion);
    if (!a) return v;
    const status: CriterionVerdict['status'] = a.statuses.includes('fail')
      ? 'fail'
      : a.statuses.includes('pass')
        ? 'pass'
        : 'unexec';

    // 有效样本不足一半 → 这一代不产出读数（下游按 absent 处理）。
    // 允许少数样本失败（上游偶发空回答），但不能只拿"成功的那一次"当整代读数：
    // 3 次里只有 1 次有读数就求均值，等于把测量噪声洗成成绩。
    const minValid = Math.ceil(sampleSets.length / 2);
    if (a.scores.length < minValid) {
      return { ...v, status, score: undefined,
        detail: `${v.detail ?? ''}｜${a.scores.length}/${sampleSets.length} 次采样有读数（不足一半），样本不完整`.trim() };
    }

    const avg = a.scores.reduce((x, y) => x + y, 0) / a.scores.length;
    return { ...v, status, score: Math.round(avg * 1000) / 1000,
      detail: `${v.detail ?? ''}｜${a.scores.length}/${sampleSets.length} 次采样均值 ${avg.toFixed(3)}`.trim() };
  });
}

/** 从 krsi 报告里抓「理由」段落（R5 的未变好理由、R3 的拒收点名等）。 */
export function extractReasons(report: string): string[] {
  const reasons: string[] = [];
  const lines = report.split('\n');
  let inReasons = false;
  for (const line of lines) {
    if (line.startsWith('理由：')) {
      inReasons = true;
      const rest = line.slice('理由：'.length).trim();
      if (rest && rest !== '（无 —— 全部指标严格变好）') {
        reasons.push(rest);
      }
      continue;
    }
    if (inReasons) {
      // 理由段结束于下一空行 / 锚定行 / 边界行
      if (line.startsWith('锚定') || line.startsWith('边界') || line.startsWith('退出码')) break;
      const trimmed = line.trim();
      if (trimmed) reasons.push(trimmed);
    }
  }
  // 兜底：拒收/核不了时，krsi 可能把 R 判据点名写在"判定"之前
  if (reasons.length === 0) {
    for (const line of lines) {
      // 匹配形如 "R1: ..." "R2: ..." "R5: ..." 的判据点名
      const m = line.match(/(R[1-6]:[^\n]+)/g);
      if (m) reasons.push(...m);
    }
  }
  return reasons;
}

/**
 * 从 krsi 报告里抓 per-metric 对比行。
 *
 * 真实行格式（由 main.go:582 生成）：
 *   "  · 指标名：旧值 → 新值（变好=true）（护栏：不得变差）"
 * 指标名与数值之间的分隔符是**全角冒号**（U+FF1A）。这里原先只写了半角 ":",
 * 与报告实际输出对不上，于是真实报告一条都匹配不到、metrics_json 恒为 null ——
 * 判决一直有，per-metric 明细却从来是空的。
 *
 * 同时兼容历史报告的半角写法，并容忍半角括号与 "->" 箭头。
 * 导出仅为可测：报告行格式是字节级契约，改动会被 rsi-report-metrics 测试打红。
 */
export function extractMetrics(report: string): RsiBridgeResult['metrics'] {
  const out: NonNullable<RsiBridgeResult['metrics']> = [];
  const metricLine =
    /^\s*·\s*(\S+?)\s*[：:]\s*(-?\d+(?:\.\d+)?)\s*(?:→|->)\s*(-?\d+(?:\.\d+)?)\s*[（(]\s*变好\s*=\s*([^）)]*?)\s*[）)]/;
  for (const line of report.split('\n')) {
    const m = line.match(metricLine);
    if (m && m[1] !== undefined) {
      out.push({
        metric: m[1],
        before: Number(m[2] ?? 0),
        after: Number(m[3] ?? 0),
        better: m[4] === 'true',
      });
    }
  }
  return out.length > 0 ? out : undefined;
}

export function safe(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
}
