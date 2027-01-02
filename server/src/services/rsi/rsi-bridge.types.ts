/**
 * rsi-bridge 公共类型与默认常量（R149-B3 自 rsi-bridge.service.ts 抽出；字段与默认值零变化）。
 */
import type { Db } from '../../repositories/db.js';

export type RsiVerdictState = 'improved' | 'not_improved' | 'refused' | 'undecidable' | 'skipped' | 'error';

export interface RsiBridgeResult {
  state: RsiVerdictState;
  /** krsi exit code —— skipped/error 时为 null。 */
  exitCode: number | null;
  reasons: string[];
  /** 解析自报告的 per-metric 对比结果（improved/not_improved 时有）。 */
  metrics?: Array<{ metric: string; before: number; after: number; better: boolean }>;
  /** 完整报告原文（供审计）。 */
  reportRaw: string;
  /** 账本文件路径。L1 还没做 Anchor，所以账本只当 artifact 存着。 */
  ledgerPath: string;
}

export interface RsiBridgeDeps {
  db: Db;
  /** krsi 可执行文件路径。默认 '/tmp/krsi'，实际安装位置可以覆盖。 */
  krsiPath?: string;
  /** agentDb 所在目录 —— 账本 JSONL 放这里的 rsi/ 子目录。 */
  dbDir: string;
  /** 生产者标识，传给 Manifest.producer。 */
  producer?: string;
  /** 单次 krsi 超时 ms。默认 10s，L1 不需要花时间。 */
  timeoutMs?: number;
}

export const DEFAULT_KRSI_PATH = '/tmp/krsi';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_PRODUCER = 'codelens-agentkernel';
