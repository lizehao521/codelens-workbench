/**
 * 判据（R132-C2）：`--root=` 归一/校验必须在 gate-root.mjs 单点收敛。
 *   1. 指向 <repo>/server（server 特征目录）→ 自动纠正为仓库根，并给出 warning；
 *   2. 指向不存在目录 → rejected，闸脚本非零退出（不得静默回落真实根）；
 *   3. 指向仓库根 → 原样通过、无 warning。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveGateRoot } from '../../scripts/lib/gate-root.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const URL_HERE = new URL('../../scripts/check-value.mjs', import.meta.url).href;
const CHECK_VALUE = join(ROOT, 'scripts', 'check-value.mjs');

let fixture = '';
beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), 'codelens-r132-root-'));
  mkdirSync(join(fixture, 'scripts'), { recursive: true });
  mkdirSync(join(fixture, 'server', 'config'), { recursive: true });
  writeFileSync(join(fixture, 'server', 'package.json'), '{"name":"fixture-server"}');
});
afterAll(() => rmSync(fixture, { recursive: true, force: true }));

describe('R132-C2 --root= 单点归一', () => {
  it('指向 server 目录：自动纠正为仓库根并告警', () => {
    const r = resolveGateRoot([`--root=${join(fixture, 'server')}`], URL_HERE);
    expect(r.root).toBe(resolve(fixture));
    expect(r.warning).toContain('server');
  });

  it('指向不存在目录：拒绝（rejected）且闸脚本非零退出', () => {
    const missing = join(fixture, 'no-such-dir');
    const r = resolveGateRoot([`--root=${missing}`], URL_HERE);
    expect(r.rejected).toBeTruthy();
    const out = spawnSync(process.execPath, [CHECK_VALUE, `--root=${missing}`], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    expect(out.status, `${out.stdout}${out.stderr}`).not.toBe(0);
    expect(`${out.stdout}${out.stderr}`).toContain('不存在');
  });

  it('指向仓库根：原样通过、无 warning', () => {
    const r = resolveGateRoot([`--root=${ROOT}`], URL_HERE);
    expect(r.root).toBe(resolve(ROOT));
    expect(r.warning).toBeUndefined();
    expect(r.rejected).toBeUndefined();
  });

  it('三个闸对 --root=<repo>/server 都告警并按仓库根运行', () => {
    for (const script of ['check-value.mjs', 'check-file-size.mjs', 'check-change-forms.mjs']) {
      const out = spawnSync(process.execPath, [join(ROOT, 'scripts', script), `--root=${join(ROOT, 'server')}`], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 60000,
      });
      expect(out.stderr, `${script}: ${out.stdout}${out.stderr}`).toContain('server 目录');
      expect(out.status, `${script}: ${out.stdout}${out.stderr}`).toBe(0);
    }
  });
});
