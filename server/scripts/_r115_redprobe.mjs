/**
 * 轮 115 · 反向探针：把 R115-C1 的实现**改回旧形态**（移除「并入后重新评估状态」），
 * 再跑判据 —— 必须红（FAIL-EXPECTED）。证明判据 ① 非恒真。
 *
 * 做法：备份 defect-registrar.ts → 用字符串替换把 R115-C1 的两处新增删除 → 跑 vitest
 * → 还原文件。失败即还原，不污染工作区。
 *
 * 运行：node --import tsx scripts/_r115_redprobe.mjs（cwd=server）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const SRC = path.join(process.cwd(), 'src', 'services', 'rsi', 'defect-registrar.ts');
const TEST = 'src/services/rsi/promote-invariant.test.ts';

const original = readFileSync(SRC, 'utf8');
// 换行符无关匹配：先归一化成 LF 找位置，再按实际偏移删除。
const norm = original.replace(/\r\n/g, '\n');

const markerLines = [
  '        // R115-C1：并入后必须重新评估状态——条目里可能刚出现 agentActionable=true 的缺陷，',
  '        // 而 status 仍是 candidate（状态是「一次性快照」而非不变式）。不重新评估就会留下',
  '        // 「状态与事实不一致」的条目：账本说它是候选，内容说它可喂给 Agent。',
  '        if (existing.status === \'candidate\' && existing.defects.some((d) => d.agentActionable)) {',
  '          existing.status = \'agent_actionable\';',
  '        }',
];
const marker = `${markerLines.join('\n')}\n`;

if (!norm.includes(marker)) {
  console.error('FAIL-EXPECTED-UNDECIDED: 找不到 R115-C1 的标记块 —— 探针需更新');
  process.exit(2);
}

// 按归一化后的位置，在实际字节里删掉对应区间（保留原始换行风格）。
const idx = norm.indexOf(marker);
const before = norm.slice(0, idx);
const after = norm.slice(idx + marker.length);
const eol = original.includes('\r\n') ? '\r\n' : '\n';
const broken = (before + after).replace(/\n/g, eol);
writeFileSync(SRC, broken, 'utf8');

let exitCode = 0;
try {
  execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', TEST, '--reporter=dot'], {
    stdio: 'pipe',
    timeout: 180000,
  });
} catch (e) {
  exitCode = typeof e.status === 'number' ? e.status : 1;
}

writeFileSync(SRC, original, 'utf8');

console.log(exitCode === 0 ? 'FAIL-EXPECTED: 旧形态仍绿 —— 判据恒真，不是判据' : `PASS-EXPECTED: 旧形态红（exit=${exitCode}）`);
process.exit(exitCode === 0 ? 1 : 0);
