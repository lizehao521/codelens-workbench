/**
 * R129-C2 判据：docs/review/_r122_dogfood.mjs 不得恒假失败，且 ROOT 语义与同批 6 脚本一致（仓库根）。
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const REVIEW = join(ROOT, 'docs', 'review');

const run = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [join(REVIEW, '_r122_dogfood.mjs'), ...args], { cwd, encoding: 'utf8', timeout: 60000 });

describe('R129-C2 _r122_dogfood 自用探针', () => {
  it('cwd=server 下 exit 0 且输出 PASS（接线字符串口径与现行代码同步）', () => {
    const r = run([], join(ROOT, 'server'));
    expect(r.status, `stderr=${(r.stderr ?? '').slice(0, 400)}`).toBe(0);
    expect(r.stdout).toContain('PASS');
  });

  it('--root=仓库根 覆盖与其它 6 个同批脚本同语义', () => {
    const r = run([`--root=${ROOT}`], join(ROOT, 'server'));
    expect(r.status, `stderr=${(r.stderr ?? '').slice(0, 400)}`).toBe(0);
    expect(r.stdout).toContain('PASS');
  });
});
