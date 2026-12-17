/** RSI Manifest 类型镜像（与 microkernel-rsi/risk.go 的 JSON 形状对齐）。 */
import type { CriterionVerdict } from '../judge/types.js';

export interface RsiArtifact {
  path: string;
  sha256: string;
  bytes: number;
}

export interface RsiCriterionDiff {
  id: string;
  change: 'tightened' | 'loosened' | 'added' | 'removed';
  note?: string;
}

export interface RsiReading {
  metric: string;
  /**
   * 数值读数。absent 时允许缺省（可选）：
   * 写 n:0 对 up 向 objective 是"退步到 0"语义（FIX H），没量到不是量到 0。
   */
  n?: number;
  basis: number; // 1-5
  source?: string;
  why_absent?: string;
  direction: 'up' | 'down';
  denominator?: number;
  /** objective = 必须严格变好；guard = 不得变差。缺省按 objective 解释（向后兼容）。 */
  role?: 'objective' | 'guard';
}

export interface RsiManifest {
  producer: string;
  generation: number;
  artifacts: RsiArtifact[];
  criteria_sha256: string;
  criteria_diff: RsiCriterionDiff[];
  readings: RsiReading[];
  claim: string;
  /**
   * FIX(H)：标识本 manifest 是「从 judge_runs 重建」而非原始落库件。
   * AGENTS.md 红线：重建条目必须标 reconstructed:true，禁止冒充原始 manifest 进锚链。
   * 可选是为了向后兼容历史 manifest（无此字段即原始件）。
   */
  reconstructed?: boolean;
  /** 重建依据（如 'judge_runs:<runId>'），供审计回查。 */
  reconstructedFrom?: string;
}

export interface BuildManifestInput {
  producer: string;
  generation: number;
  /** Agent 判据塔的单轮判决。 */
  verdicts: CriterionVerdict[];
  /** 可选：产物指纹（从 tool_results / fs-write 汇总的 sha256）。L1 先不传也行 —— R2 会拒收同字节假改进。 */
  artifacts?: RsiArtifact[];
  /** 可选：判据集的 sha256（当前版本可先填固定值 'agentkernel/criteria@L1'）。 */
  criteriaSha256?: string;
  /** 可选：判据变更 diff。L1 判据集固定，为空数组。 */
  criteriaDiff?: RsiCriterionDiff[];
  /** 可选：简短声明，默认由 generation 自动合成。 */
  claim?: string;
  /** 可选：重建标记（仅从历史判决还原时由桥接层传入，见 RsiManifest）。 */
  reconstructed?: boolean;
  reconstructedFrom?: string;
}
