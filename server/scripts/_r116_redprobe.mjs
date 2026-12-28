/**
 * 轮 116 · 反向探针：把 R116-C1 的 2 行修法回退成旧形态，判据必须重新变红
 * （证明 promote-source-invariant.test.ts 不是恒真装饰）。
 *
 * 做法：备份 defect-registrar.ts → 把 `defect.agentActionable` 改回
 *       `existing.defects.some((d) => d.agentActionable)` → 跑判据 → 恢复文件。
 * 运行：node scripts/_r116_redprobe.mjs（cwd=server）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const FILE = path.resolve('src', 'services', 'rsi', 'defect-registrar.ts');
const NEW_FORM = 'if (existing.status === \'candidate\' && defect.agentActionable) {';
const OLD_FORM = 'if (existing.status === \'candidate\' && existing.defects.some((d) => d.agentActionable)) {';

const before = readFileSync(FILE, 'utf8');
if (!before.includes(NEW_FORM)) {
  console.error('NEW_FORM 未在源文件中找到 —— 探针前提不成立（先确认实现形态）');
  process.exit(2);
}

let restored = false;
const restore = () => {
  if (!restored) {
    writeFileSync(FILE, before, 'utf8');
    restored = true;
  }
};

try {
  writeFileSync(FILE, before.replace(NEW_FORM, OLD_FORM), 'utf8');
  let red = false;
  let summary = '';
  try {
    execFileSync(
      process.execPath,
      ['node_modules/vitest/vitest.mjs', 'run', 'src/services/rsi/promote-source-invariant.test.ts'],
      { encoding: 'utf8', stdio: 'pipe' },
    );
    summary = '旧形态竟然全绿（探针未生效）';
  } catch (e) {
    red = true;
    summary = '旧形态红（exit != 0）';
  }
  console.log(`旧形态：${summary}`);
  console.log(red ? 'PASS-EXPECTED: 旧形态红 —— 判据非恒真' : 'FAIL: 判据恒真，必须修');
  restore();
  process.exit(red ? 0 : 1);
} finally {
  restore();
}
