/**
 * checkpoint 的通用纯工具（C11/C14 消 B：从 checkpoint.service.ts 抽出，行为逐字不变）。
 *
 * 只依赖 node:crypto / node:fs/promises / node:path；不反向 import checkpoint.service.ts
 * （避免运行时循环依赖）。
 */
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_LABEL = 'auto';
const MAX_LABEL_LEN = 200;
const MAX_NOTE_LEN = 160;
const HASH_CHUNK = 64 * 1024;

const CREDENTIAL_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.npmrc',
  '.netrc',
  'credentials',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
]);
const CREDENTIAL_EXT = /\.(pem|key|p12|pfx|jks|keystore)$/i;
const CREDENTIAL_DIRS = new Set(['.ssh', '.aws', '.gnupg', '.config']);

/** 凭证类文件不进快照（防泄漏）：正文可能包含密钥，且不需要被 Agent 回滚。 */
export function isCredentialPath(relPath: string): boolean {
  const segments = relPath.split('/');
  const base = segments[segments.length - 1] ?? '';
  if (segments.some((s) => CREDENTIAL_DIRS.has(s))) return true;
  if (CREDENTIAL_BASENAMES.has(base)) return true;
  if (base.startsWith('.env.')) return true;
  return CREDENTIAL_EXT.test(base);
}

/**
 * 生成快照 label：用户 label（缺省 auto）+ 跳过统计。
 *
 * 超限/跳过**必须可见**——否则「快照只存了 3 个文件」会被误读成「工作区只有 3 个文件」。
 */
export function buildLabel(userLabel: string | undefined, skipped: Map<string, number>): string {
  const base = (typeof userLabel === 'string' ? userLabel.trim() : '') || DEFAULT_LABEL;
  const clipped = base.length > MAX_LABEL_LEN ? `${base.slice(0, MAX_LABEL_LEN)}…` : base;
  if (skipped.size === 0) return clipped;
  const parts: string[] = [];
  for (const [reason, count] of [...skipped.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    parts.push(`${reason}:${count}`);
  }
  const note = `[skipped ${[...skipped.values()].reduce((a, b) => a + b, 0)}: ${parts.join(', ')}]`;
  return `${clipped} ${note.length > MAX_NOTE_LEN ? `${note.slice(0, MAX_NOTE_LEN)}…` : note}`;
}

/** 跳过统计（结构化，供调用方直接判断，不只是人读的 label 文本）。 */
export function skippedReport(skipped: Map<string, number>): { count: number; reasons: Record<string, number> } {
  const reasons: Record<string, number> = {};
  for (const [reason, count] of [...skipped.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    reasons[reason] = count;
  }
  return {
    count: [...skipped.values()].reduce((a, b) => a + b, 0),
    reasons,
  };
}

/** 统计跳过原因。 */
export function bump(map: Map<string, number>, reason: string): void {
  map.set(reason, (map.get(reason) ?? 0) + 1);
}

/** 统一成 POSIX 风格相对路径（manifest 里跨平台可读）。 */
export function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/**
 * 计算文件 sha256。
 * 分块读（64KB）流式喂 hash —— 不把整个文件读进内存（大文件快照不该撑爆内存）。
 */
export async function sha256File(absPath: string): Promise<string> {
  const hash = createHash('sha256');
  const handle = await open(absPath, 'r');
  try {
    // for await 属判据豁免的流式消费：仍按 HASH_CHUNK 逐块串行喂 hash（不并发、不整文件进内存）。
    for await (const chunk of handle.createReadStream({ autoClose: false, highWaterMark: HASH_CHUNK })) {
      hash.update(chunk as Buffer);
    }
  } finally {
    await handle.close();
  }
  return hash.digest('hex');
}
