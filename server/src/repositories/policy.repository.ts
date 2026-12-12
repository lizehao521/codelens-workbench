/**
 * Policy repository — the versioned π surface (强化内核宣言第1节).
 *
 * π is the ONLY surface allowed to self-modify, and every mutation must be
 * rollable. We keep the full version history (append-only, never DELETE) so a
 * rollback is itself an auditable record, not a destructive action.
 *
 *   current π' = the row with the MAX version
 *
 * `source_judgment` on each row records which judgment r triggered the change
 * (r must come from a Judge — never from "looks fine").
 */

import type { Db } from './db.js';

/** 单条经验的生命周期状态：缺省（未记录）视为 active。 */
export type LessonStatus = 'active' | 'superseded' | 'contradicted';

export interface Policy {
  /** 经验/提示（π 的「提示」面）：注入下一轮 Act 的 system prompt。 */
  lessons: string[];
  /** 可调阈值（π 的「阈值」面）：预留给后续真实使用者。 */
  thresholds: Record<string, number>;
  /** 每条经验的状态（可选，缺省视为全 active；仅在有值时写入以保持旧 JSON 形状不变）。 */
  lessonStatus?: Record<string, LessonStatus>;
}

export const EMPTY_POLICY: Policy = { lessons: [], thresholds: {} };

/** 坏 JSON/形状不符 → null（由调用方决定回落，不让整个策略面 500）。 */
function parsePolicy(raw: string): Policy | null {
  try {
    const parsed = JSON.parse(raw) as Partial<Policy> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.lessons) || !parsed.thresholds || typeof parsed.thresholds !== 'object') return null;
    return parsed as Policy;
  } catch {
    return null;
  }
}

export interface PolicyVersionRow {
  id: number;
  version: number;
  policyJson: string;
  parentVersion: number | null;
  sourceJudgment: string | null;
  createdAt: number;
}

export interface CurrentPolicy {
  policy: Policy;
  version: number;
}

export class PolicyRepository {
  constructor(private readonly db: Db) {}

  /** 当前 π' 与其版本号；无记录时返回 EMPTY_POLICY / version 0。 */
  getCurrent(): CurrentPolicy {
    const row = this.db.get<{ policy_json: string; version: number }>(
      `SELECT policy_json, version FROM policy_versions ORDER BY version DESC LIMIT 1`,
    );
    if (!row) return { policy: structuredClone(EMPTY_POLICY), version: 0 };
    // 坏 JSON 不能让整个策略面 500：回落到空策略，同时保留真实版本号便于定位。
    return { policy: parsePolicy(row.policy_json) ?? structuredClone(EMPTY_POLICY), version: row.version };
  }

  getVersion(version: number): Policy | undefined {
    const row = this.db.get<{ policy_json: string }>(
      `SELECT policy_json FROM policy_versions WHERE version = ?`,
      [version],
    );
    return row ? (parsePolicy(row.policy_json) ?? undefined) : undefined;
  }

  /**
   * S-4 真 CAS：只有当「当前 MAX(version) + 1」仍等于 expectedVersion 时才插入；
   * 并发后写者拿不到 expected（0 行），不会先落库再抛错。返回 null = CAS 冲突。
   * parentVersion 是内容来源（普通更新 = 上一版；回滚 = 目标版本）。
   */
  insertVersion(
    policy: Policy,
    parentVersion: number | null,
    sourceJudgment: string | null,
    expectedVersion: number = (parentVersion ?? 0) + 1,
  ): number | null {
    const row = this.db.get<{ version: number }>(
      `INSERT INTO policy_versions (version, policy_json, parent_version, source_judgment, created_at)
       SELECT ?, ?, ?, ?, ?
       WHERE (SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions) = ?
       RETURNING version`,
      [expectedVersion, JSON.stringify(policy), parentVersion, sourceJudgment, Date.now(), expectedVersion],
    );
    return row?.version ?? null;
  }

  listVersions(): PolicyVersionRow[] {
    return this.db.all<PolicyVersionRow>(
      `SELECT id, version, policy_json AS policyJson, parent_version AS parentVersion,
              source_judgment AS sourceJudgment, created_at AS createdAt
       FROM policy_versions ORDER BY version ASC`,
    );
  }
}
