/**
 * R118-C1 反向探针：把 defect-registrar.ts 行数人为补回 301 → 判据 ① 必红。
 * 证明判据不是恒真。跑完自动还原。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(HERE, '..');
const TARGET = path.join(SERVER, 'src', 'services', 'rsi', 'defect-registrar.ts');
const original = readFileSync(TARGET, 'utf8');

const vitest = () =>
  execFileSync(
    'node',
    ['node_modules/vitest/vitest.mjs', 'run', 'src/services/rsi/defect-registrar-lines.test.ts'],
    { cwd: SERVER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

let redOk = false;
let greenOk = false;
let detail = '';

try {
  // 人为补回 2 行（299 → 301），触发 ① 的红
  writeFileSync(TARGET, `${original}\n// probe pad line 1\n// probe pad line 2\n`, 'utf8');
  try {
    vitest();
    detail = 'unexpected: 判据在 301 行下仍全绿（恒真，判据失效）';
  } catch (e) {
    const out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    redOk = /to be less than or equal to 300/.test(out);
    detail = redOk ? '301 行 → ① 红（PASS-EXPECTED）' : `意外失败：${out.slice(0, 300)}`;
  }
} finally {
  writeFileSync(TARGET, original, 'utf8');
}

try {
  vitest();
  greenOk = true;
} catch (e) {
  detail += ` | restore 后仍失败：${(e.stdout ?? '').slice(0, 200)}`;
}

console.log(JSON.stringify({ redOk, greenOk, detail }, null, 2));
process.exit(redOk && greenOk ? 0 : 1);
