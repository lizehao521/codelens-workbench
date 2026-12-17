/**
 * 重建 manifest 的审计标记工具。
 *
 * 从 judge_runs 还原的 manifest 必须自标 reconstructed，否则落库 / 进锚链后会
 * 冒充原始 manifest（AGENTS.md 红线：重建条目必须标记）。这里把标记的生成内聚到
 * 一处，桥接层只负责把字段摊进 evidence / anchor / reasons_json。
 */
import type { RsiManifest } from './manifest-types.js';

/** buildManifest 的重建标记入参：只有还原路径才传。 */
export function reconstructedMeta(
  runId: number,
  sessionId: string,
  generation: number,
): { reconstructed: true; reconstructedFrom: string } {
  return {
    reconstructed: true,
    reconstructedFrom: `judge_runs#${runId}（session=${sessionId}, gen=${generation}）`,
  };
}

/**
 * 锚链证据行显式携带重建标记，防止还原件冒充原始 manifest。
 * 标记同时写进 prev_manifest 对象与 evidence_hash 覆盖的范围，无法被静默抹去；
 * 行首也带一份，离线审计无需展开 evidence 即可看出 prev 是否重建件。
 */
export function reconstructionAuditFields(prevManifest: RsiManifest | null): {
  prev_manifest_reconstructed: boolean;
  prev_manifest_reconstructed_from: string | null;
} {
  return {
    prev_manifest_reconstructed: prevManifest?.reconstructed === true,
    prev_manifest_reconstructed_from: prevManifest?.reconstructedFrom ?? null,
  };
}

/**
 * policy_rsi_runs 无 dedicated 列，用带前缀的审计行把重建标记写进 reasons_json
 * （仍是字符串数组，读取方兼容）；真正的结构化标记随 prevManifest 进入锚链 evidence。
 */
export function auditReasons(reasons: string[], prevManifest: RsiManifest | null): string[] {
  return prevManifest?.reconstructed
    ? [
        ...reasons,
        `[audit] prev_manifest_reconstructed=true from=${prevManifest.reconstructedFrom ?? 'unknown'}`,
      ]
    : reasons;
}
