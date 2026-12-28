/**
 * R126-C1 红证据（判据先行）：`docs/review/_r124_dogfood.mjs` 的 [3] 步仍在**无 `--reason=`**
 * 的情况下调 `--tighten` —— 轮 125-C1 已把「缺 reason 就拒绝」立成闸门，
 * 这条探针于是恒红（步骤 3 被拒），整份自用验用留痕不可信。
 *
 * 用法：node docs/review/_r126_red_probe.mjs   （cwd=仓库根）
 * 输出：exit 0 = 已恢复绿（探针不再违反契约）；exit 1 = 仍红（复现成立）。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROBE = join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');

// 契约面：探针源码里不允许出现裸的 --tighten 调用（必须带 --reason=）
const src = readFileSync(PROBE, 'utf8');
const lines = src.split('\n');
const bare = lines.filter((l) => /--tighten/.test(l) && !/--reason=/.test(l) && !/^\s*[*/]/.test(l));

const r = spawnSync(process.execPath, [PROBE], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
const step3Rejected = /\[拒绝\]/.test(out);
const pass = /pass=true/.test(out);

const out_lines = [
  `探针源码里裸 --tighten 行：${bare.length}`,
  ...bare.map((l) => `  ${l.trim()}`),
  `探针实跑 exit=${r.status} 出现[拒绝]=${step3Rejected} pass=true=${pass}`,
];
console.log(out_lines.join('\n'));
process.exit(bare.length === 0 && r.status === 0 && pass && !step3Rejected ? 0 : 1);
