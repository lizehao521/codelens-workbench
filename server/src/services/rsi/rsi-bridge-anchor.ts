/**
 * rsi-bridge 的 Anchor 落链（R149-B3 自 rsi-bridge.service.ts 抽出；行为等价）。
 *
 * 版本口径（见 `rsi-loop.md` §6）：
 *   · v1 = 历史行：`JSON.stringify` 固定键序，只覆盖 prev/manifest/verdict/exit/gen/ts；
 *   · v2 = 新行：canonical JSON，并补全 §6 证据原像（prev/next manifest、verdict、
 *     exit_code、reasons、metrics、report_raw）。原像本体随行落盘，离线即可复算。
 *
 * 追加时**只写新行**：旧行缺 `hash_version` 一律按 v1 解释，绝不回写或重签历史。
 */
import { createHash } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { canonicalJson } from './ledger-verify.js';
import { reconstructionAuditFields } from './rsi-reconstruction.js';
import type { RsiManifest } from './manifest-builder.js';
import type { RsiBridgeResult } from './rsi-bridge.types.js';

/** 读账本最后一条 anchor 行里的 anchor_hash（非 anchor 行 / 空内容 → null；坏 JSON 抛出，由调用方兜底）。 */
export function readPrevAnchorHash(content: string): string | null {
  const lastLine = content.trim().split('\n').pop();
  if (!lastLine) return null;
  const last = JSON.parse(lastLine) as { type?: string; anchor_hash?: string };
  // krsi 本身也会往 ledger 写 metric 行——只取 type='anchor' 的才是上一个锚点
  return last.type === 'anchor' && last.anchor_hash ? last.anchor_hash : null;
}

export interface AnchorRecordInput {
  generation: number;
  producer: string;
  manifest: RsiManifest;
  prevManifest: RsiManifest | null;
  result: RsiBridgeResult;
  prevAnchorHash: string | null;
  ts: number;
}

/** 计算一条 v2 Anchor 行（哈希链 + 证据原像）；纯函数。 */
export function buildAnchorRecord(input: AnchorRecordInput): Record<string, unknown> {
  const { generation, producer, manifest, prevManifest, result, prevAnchorHash, ts } = input;
  const manifestHash = createHash('sha256')
    .update(JSON.stringify(manifest))
    .digest('hex');
  const prevManifestHash = prevManifest
    ? createHash('sha256').update(JSON.stringify(prevManifest)).digest('hex')
    : null;

  const evidence = {
    gen: generation,
    producer,
    prev_manifest: prevManifest,
    next_manifest: manifest,
    ...reconstructionAuditFields(prevManifest),
    verdict: result.state,
    exit_code: result.exitCode,
    reasons: result.reasons,
    metrics: result.metrics ?? [],
    report_raw: result.reportRaw,
  };
  const evidenceHash = createHash('sha256')
    .update(canonicalJson(evidence))
    .digest('hex');

  const anchorInput = canonicalJson({
    prev_anchor: prevAnchorHash,
    manifest_hash: manifestHash,
    prev_manifest_hash: prevManifestHash,
    evidence_hash: evidenceHash,
    verdict: result.state,
    exit_code: result.exitCode,
    generation,
    timestamp: ts,
  });
  const anchorHash = createHash('sha256').update(anchorInput).digest('hex');

  return {
    type: 'anchor' as const, hash_version: 2, generation,
    anchor_hash: anchorHash, prev_anchor_hash: prevAnchorHash, manifest_hash: manifestHash,
    prev_manifest_hash: prevManifestHash, evidence_hash: evidenceHash,
    ...reconstructionAuditFields(prevManifest),
    verdict: result.state, exit_code: result.exitCode, timestamp: ts, evidence,
  };
}

/**
 * 给锚链文件追加一条 Anchor 行。失败不抛：Anchor 是 P3 增强，不能因此让 bridge verdict 变 error。
 */
export async function appendAnchorRecord(
  ledgerPath: string,
  generation: number,
  manifest: RsiManifest,
  prevManifest: RsiManifest | null,
  result: RsiBridgeResult,
  producer: string,
): Promise<void> {
  try {
    // 读上一个 anchor_hash（作为 prev_anchor_hash），形成链
    let prevAnchorHash: string | null = null;
    try {
      prevAnchorHash = readPrevAnchorHash(await readFile(ledgerPath, 'utf-8'));
    } catch {
      // ledger 还没内容（首次运行）或格式不对 → prev=null，链头从 null 开始
    }
    const anchor = buildAnchorRecord({
      generation, producer, manifest, prevManifest, result, prevAnchorHash, ts: Date.now(),
    });
    await appendFile(ledgerPath, JSON.stringify(anchor) + '\n');
  } catch {
    // Anchor 落链失败不阻断主流程——P3 是增强不是必要项
  }
}
