/**
 * rsi-bridge 的判决证据原像 / 深判子行 / 套件地板子行拼装（R149-B3 自 rsi-bridge.service.ts 抽出；行为等价）。
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CriterionVerdict } from '../judge/types.js';
import {
  readSuiteScores,
  suiteFloorVerdict,
  SUITE_FLOOR_CRITERION,
  type SuiteScore,
} from '../judge/eval-rate.js';
import type { RsiArtifact } from './manifest-builder.js';
import { safe } from './rsi-bridge-parse.js';

/** 钉住本轮判决的证据原像正文（字段顺序与缩进 = 落盘逐字节契约）。 */
export function buildEvidenceBody(args: {
  sessionId: string;
  generation: number;
  judgeRunId: number;
  verdicts: CriterionVerdict[];
  capturedAt?: string;
}): string {
  return JSON.stringify(
    {
      sessionId: args.sessionId,
      generation: args.generation,
      judgeRunId: args.judgeRunId,
      capturedAt: args.capturedAt ?? new Date().toISOString(),
      verdicts: args.verdicts,
    },
    null,
    2,
  );
}

/** 证据原像的真 sha256 + 真字节数。 */
export function evidenceDigest(evidenceBody: string): { sha256: string; bytes: number } {
  return {
    sha256: createHash('sha256').update(evidenceBody, 'utf8').digest('hex'),
    bytes: Buffer.byteLength(evidenceBody, 'utf8'),
  };
}

/**
 * 证据文件对应的 artifact 描述。
 * 路径要相对 **进程 cwd**：krsi 以继承的 cwd 解析产物路径做内容哈希复核。
 */
export function evidenceArtifact(evidencePath: string, digest: { sha256: string; bytes: number }): RsiArtifact {
  return {
    path: path.relative(process.cwd(), evidencePath),
    sha256: digest.sha256,
    bytes: digest.bytes,
  };
}

/**
 * 把 L2 深判子行作为额外 semantic.completion verdict 拼进判决（basis=2 Relayed）。
 * 非 pass/fail/inconclusive 的深判不拼，原样返回。
 */
export function withDeepVerdict(
  verdicts: CriterionVerdict[],
  deepRow: { verdict: string; score: number } | undefined,
): CriterionVerdict[] {
  if (!deepRow || !['pass', 'fail', 'inconclusive'].includes(deepRow.verdict)) return verdicts;
  return [
    ...verdicts,
    {
      layer: 'L2',
      criterion: 'semantic.completion',
      status: deepRow.verdict === 'pass' ? 'pass' : 'fail',
      score: deepRow.score,
      detail: `深判 score=${deepRow.score.toFixed(3)}`,
    },
  ];
}

/**
 * 0.5 套件级地板（护栏）：堵住「修 A 打坏 B，整机率仍上涨」的假绿。
 * prevGeneration > 0：读上一代证据原像里的套件明细作基线再算地板；
 * prevGeneration === 0：有套件读数时确立基线（score=1），否则不拼。
 */
export async function applySuiteFloor(
  verdicts: CriterionVerdict[],
  opts: { rsiDir: string; sessionId: string; prevGeneration: number },
): Promise<CriterionVerdict[]> {
  const { rsiDir, sessionId, prevGeneration } = opts;
  if (prevGeneration > 0) {
    let prevSuites: SuiteScore[] | null = null;
    try {
      const prevEvidence = await readFile(
        path.join(rsiDir, `${safe(sessionId)}-gen${prevGeneration}-evidence.json`),
        'utf8',
      );
      prevSuites = readSuiteScores(
        (JSON.parse(prevEvidence) as { verdicts?: CriterionVerdict[] }).verdicts ?? [],
      );
    } catch {
      prevSuites = null;
    }
    const curSuites = readSuiteScores(verdicts);
    const floor = suiteFloorVerdict(prevSuites, curSuites);
    return [
      ...verdicts,
      floor ?? {
        layer: 'L1',
        criterion: SUITE_FLOOR_CRITERION,
        status: 'unexec',
        detail: prevSuites
          ? '本代没有套件级读数，套件地板无法计算'
          : `上一代（第 ${prevGeneration} 代）无可用的套件明细，套件地板无基线`,
      },
    ];
  }
  // 首代：确立基线。没有更早的读数可比，"不回退"在本代真空成立——
  // 但必须写成 1.0 而不是 absent，否则下一代取 prev 时这条指标不存在，护栏失效。
  const curSuites = readSuiteScores(verdicts);
  if (!curSuites) return verdicts;
  return [
    ...verdicts,
    {
      layer: 'L1',
      criterion: SUITE_FLOOR_CRITERION,
      status: 'pass',
      score: 1,
      detail: `套件地板：确立基线（${curSuites.length} 个套件），本代无可比对象`,
      data: { baseline: curSuites.map((s) => `${s.id} ${s.passed}/${s.total}`) },
    },
  ];
}

/**
 * 读某代的证据原像文件，返回可校验的 artifact 描述。
 * 文件不存在（历史遗留代 / 首次运行）→ undefined，由 buildManifest 走 readings 兜底。
 */
export async function readEvidenceArtifact(
  rsiDir: string,
  sessionId: string,
  generation: number,
): Promise<RsiArtifact[] | undefined> {
  const p = path.join(rsiDir, `${safe(sessionId)}-gen${generation}-evidence.json`);
  try {
    const body = await readFile(p);
    return [
      {
        // 与 next 侧同口径：相对进程 cwd，krsi 才能真的复核内容哈希
        path: path.relative(process.cwd(), p),
        sha256: createHash('sha256').update(body).digest('hex'),
        bytes: body.byteLength,
      },
    ];
  } catch {
    return undefined;
  }
}
