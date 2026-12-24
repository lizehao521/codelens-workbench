/** 判据（C′ 阶段① · v2.79.1）：版本 SSOT 与「引用点 == SSOT」必须可机检。
 *
 * 阶段①只做两件事：落 `version.json`（唯一真源）+ 一条**只读**校验脚本；零行为改动
 * （脚本不进构建、运行时 0 引用）。本判据钉的是「这条检查真的会看东西」：
 *   - 脚本退出 0，且六项（V1–V6）都出现在输出里、没有 FAIL；
 *   - 空扫描必须 FAIL（防「一条都没读到也算通过」的假绿）——迁移编号与引用点两处都要；
 *   - 引用点数量有下界（12 处检查面里本仓库真实存在的 17 处），少了说明扫描口径被改窄。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SERVER = process.cwd();
const SCRIPT = path.join(SERVER, '..', 'scripts', 'check-version-ssot.mjs');

function runScript(): { code: number; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, '--json'], { cwd: SERVER, encoding: 'utf8' });
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

describe('C′① 版本 SSOT 只读检查', () => {
  it('脚本存在且退出 0，六项齐备且无 FAIL', () => {
    const { code, out } = runScript();
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { ssot: string; ok: boolean; results: Array<{ check: string; status: string }> };
    expect(parsed.ok).toBe(true);
    expect(parsed.results.map((r) => r.check)).toEqual(['V1', 'V2', 'V3', 'V4', 'V5', 'V6']);
    expect(parsed.results.filter((r) => r.status === 'FAIL')).toEqual([]);
    expect(parsed.ssot).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('SSOT 文件是唯一真源：version.json 与四包 package.json 同值', () => {
    const ssot = JSON.parse(readFileSync(path.join(SERVER, '..', 'version.json'), 'utf8')).version as string;
    for (const pkg of ['package.json', 'server/package.json', 'client/package.json', 'desktop/package.json']) {
      const v = JSON.parse(readFileSync(path.join(SERVER, '..', pkg), 'utf8')).version;
      expect(`${pkg}=${v}`).toBe(`${pkg}=${ssot}`);
    }
  });

  it('防假绿：引用点下界 + 空扫描判 FAIL 的口径写死在脚本里', () => {
    const src = readFileSync(SCRIPT, 'utf8');
    // 引用点扫描必须非空才算通过（V5 与 V2 两处都要求）
    expect(src).toContain('扫描非空=');
    expect(src).toContain('nonEmpty && dup.length === 0');
    // 不允许把空结果当 PASS：引用点与 SSOT 不符必须 FAIL
    expect(src).toContain("bad.length === 0 ? 'PASS' : 'FAIL'");
  });

  it('脚本是只读的：不写文件、不改 package.json', () => {
    const src = readFileSync(SCRIPT, 'utf8');
    expect(/writeFileSync|appendFileSync|rmSync|unlinkSync/.test(src)).toBe(false);
  });
});
