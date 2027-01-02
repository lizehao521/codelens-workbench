// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { RunReport } from './run-report';
import type { AgentStagePayload } from './sse';

export interface SandboxGrantRequest {
  requestId: string;
  dir: string;
  sensitive: boolean;
  reason: string;
  expiresAt: number;
}

// ── D：审计台 / C：续跑冲突 ─────────────────────────────────

export interface RunAuditFileDiff {
  path: string;
  /** 'write' | 'create'：create 表示本 run 新建的文件（before 为空、撤销时删除）。 */
  operation: 'write' | 'create';
  step: number | null;
  checkpointId: string;
  toolCallIds: string[];
  added: number;
  removed: number;
  /** 快照落库时算好的历史 diff（绝不是用当前磁盘重算）。 */
  diff: string;
  beforeSha256: string | null;
  afterSha256: string | null;
}

export interface RunAuditStep {
  step: number | null;
  checkpointId: string;
  toolCallIds: string[];
  createdAt: number;
  status: 'active' | 'pruned';
  restoredAt: number | null;
  files: RunAuditFileDiff[];
}

export interface RunAuditFileEntry {
  path: string;
  /** 最后一次出现时的操作；create 在文件树标「新增」。 */
  operation?: 'write' | 'create';
  steps: Array<{
    step: number | null;
    checkpointId: string;
    status: 'active' | 'pruned';
    restoredAt: number | null;
    toolCallIds: string[];
  }>;
}

export interface RunAuditResponse {
  runId: string;
  report: RunReport | null;
  budget: Record<string, unknown> | null;
  cost: Record<string, unknown> | null;
  stages: AgentStagePayload[];
  approvals: Array<Record<string, unknown>>;
  files: RunAuditFileEntry[];
  steps: RunAuditStep[];
  fileCount: number;
  totalBytes: number;
  undo: { runAvailable: boolean; activeSnapshots: number };
}

export interface ResumeConflict {
  path: string;
  expectedSha256: string;
  actualSha256: string | null;
  step: number | null;
  checkpointId: string;
}

export type ResumeResponse =
  | {
      status: 'ok';
      plan: { runId: string; sessionId: string; resumeFromCallId: string | null; step: number | null };
    }
  | { status: 'conflict'; conflicts: ResumeConflict[] }
  | { status: 'not_found' }
  | { status: 'not_resumable'; reason: string };
