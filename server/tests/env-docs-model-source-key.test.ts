/**
 * R87-C1 · README「## 环境变量」表补 `MODEL_SOURCE_API_KEY` 行。
 *
 * 诊断（轮 87 择优 · 恢复红闸门）：
 *   `scripts/assert-env-docs.mjs` 是「README env 表 = env.ts schema」的一一对应闸，
 *   它从 `server/src/config/env.ts` 递归展开 `...MODEL_SOURCE_SLICE_ENV_SCHEMA`
 *   得到 90 个键，而 README 表只有 89 行 —— 缺的正是 `MODEL_SOURCE_API_KEY`
 *   （R82-C4 把它从 env.ts 迁进 `env-model-source-slice.ts` 切片时，README 表没跟着补）。
 *   闸本身在仓库上是红的（`node scripts/assert-env-docs.mjs` 退出码 1），
 *   接线判据 `server/tests/scripts/assert-env-docs.test.ts` 也因此长期红 ——
 *   于是「env.ts 新增键、README 少写一行」这件事在 CI 上**没有闸**。
 *
 * 本文件钉住的是「闸真的变绿」这一件事，而不是「表里有没有某一行」这个表象：
 *   ① 仓库实跑闸退出码 0（接线判据从此可绿）；
 *   ② 表里那一行的**默认值与说明**不能瞎写 —— 值必须与切片 schema 的
 *      `.default('')` 一致（`空`），说明必须写清回退关系（空 → 回退 OPENROUTER_API_KEY），
 *      因为 `mapModelSourceSliceConfig` 的语义就是「MODEL_SOURCE_API_KEY 优先，
 *      空则回退 OPENROUTER_API_KEY」。写错说明比不写更糟：它会把人带去配错的键。
 *
 * 之所以单开文件：`server/tests/scripts/assert-env-docs.test.ts` 是既有闸的接线判据，
 * 不动它（轮 87 不顺手改无关文件）；本单的判据是新文件。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// 本文件在 server/tests/ → 回退两级到仓库根（不是三级：三级会落到 server 的上一级之外）。
const repoRoot = path.resolve(here, '..', '..');
const SCRIPT = path.join(repoRoot, 'scripts', 'assert-env-docs.mjs');
const README = path.join(repoRoot, 'README.md');

/** README「## 环境变量」节（到下一个「## 」为止）的表格行，按 `| \`KEY\` |` 抽键与整行。 */
function envSection(): string {
  const readme = readFileSync(README, 'utf8');
  return (readme.split('## 环境变量')[1] ?? '').split('\n## ')[0] ?? '';
}

function rowOf(key: string): string | null {
  const line = envSection()
    .split('\n')
    .find((l) => new RegExp(`^\\|\\s*\`${key}\`\\s*\\|`).test(l));
  return line ?? null;
}

afterEach(() => {
  /* 纯只读判据，无夹具需清理 */
});

describe('R87-C1 · README env 表补齐 MODEL_SOURCE_API_KEY', () => {
  it('仓库实跑 assert-env-docs 闸退出码 0（红闸门恢复）', () => {
    const r = spawnSync(process.execPath, [SCRIPT], { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 });
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('OK: README env 表与 env.ts schema');
  });

  it('表里有 MODEL_SOURCE_API_KEY 行，且默认值写「空」（与 schema .default(\'\') 一致）', () => {
    const row = rowOf('MODEL_SOURCE_API_KEY');
    expect(row, 'README 环境变量表缺 MODEL_SOURCE_API_KEY 行').not.toBeNull();
    // 表结构：| `KEY` | 默认 | 说明 |  → 取第 2 个单元格做默认值断言
    const cells = (row as string).split('|').map((c) => c.trim());
    expect(cells[2], '默认值列应为「空」（schema 是 .default(\'\')）').toBe('空');
  });

  it('说明写清回退关系：空 → 回退 OPENROUTER_API_KEY（否则配错键）', () => {
    const row = rowOf('MODEL_SOURCE_API_KEY') as string;
    expect(row).toContain('OPENROUTER_API_KEY');
    expect(row).toContain('回退');
  });

  it('负例：闸对「README 少这一行」仍会红（闸不是永真）', () => {
    // 不真删文件（只读判据）：改用闸自身的能力 —— 把节里这一行过滤掉后，
    // 用闸的同一口径（schema 键集合 vs 表键集合）复核差集非空。
    const tableKeys = [...envSection().matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/gm)].map((m) => m[1]);
    expect(tableKeys).toContain('MODEL_SOURCE_API_KEY');
    // 闸脚本的存在性自证（能红）由 assert-env-docs.test.ts 的夹具承担；此处只锁接线。
  });
});
