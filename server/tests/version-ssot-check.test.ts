/** 判据（C′ 阶段① · v2.79.1）：版本 SSOT 与「引用点 == SSOT」必须可机检。
 *
 * 阶段①只做两件事：落 `version.json`（唯一真源）+ 一条**只读**校验脚本；零行为改动
 * （脚本不进构建、运行时 0 引用）。本判据钉的是「这条检查真的会看东西」：
 *   - 脚本退出 0，且六项（V1–V6）都出现在输出里、没有 FAIL；
 *   - 空扫描必须 FAIL（防「一条都没读到也算通过」的假绿）——迁移编号与引用点两处都要；
 *   - 引用点数量有下界（12 处检查面里本仓库真实存在的 17 处），少了说明扫描口径被改窄。
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/** 阶段② · v2.79.2：四包与 lock 的版本是**生成物**，判据要证明「生成链真的在生成」，
 * 而不是又回到"手改 12 处、再断言相等"。全部在临时树里跑，绝不写真实仓库。 */
const SYNC = path.join(SERVER, '..', 'scripts', 'sync-version.mjs');
const ROOT = path.join(SERVER, '..');
const GEN_FILES = [
  'package.json', 'package-lock.json',
  'server/package.json', 'server/package-lock.json',
  'client/package.json', 'client/package-lock.json',
  'desktop/package.json', 'desktop/package-lock.json',
];

function tmpTree(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ssot-'));
  for (const rel of [...GEN_FILES, 'version.json']) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    copyFileSync(path.join(ROOT, rel), path.join(dir, rel));
  }
  return dir;
}
const runSync = (args: string[]) => {
  const r = spawnSync(process.execPath, [SYNC, ...args], { cwd: SERVER, encoding: 'utf8' });
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

describe('C′② 版本生成链（SSOT → 四包 + 四 lock）', () => {
  it('真实仓库无漂移：--check 退出 0（等价于「写入后 git diff 为空」）', () => {
    const { code, out } = runSync(['--check']);
    expect(code).toBe(0);
    expect(out).toContain('全部等于 SSOT');
    expect(out).not.toContain('DRIFT');
  });

  it('生成链真的会写：改 SSOT → 12 处版本点全部跟随（含 lock 顶层与 packages[""]）', () => {
    const dir = tmpTree();
    const ssotPath = path.join(dir, 'version.json');
    const ssot = JSON.parse(readFileSync(ssotPath, 'utf8'));
    ssot.version = '9.9.9';
    ssot.contract = '9.9.9';
    writeFileSync(ssotPath, `${JSON.stringify(ssot, null, 2)}\n`, 'utf8');
    const { code, out } = runSync([`--root=${dir}`]);
    expect(code).toBe(0);
    expect(out).toContain('WRITTEN');
    for (const rel of GEN_FILES) {
      const d = JSON.parse(readFileSync(path.join(dir, rel), 'utf8'));
      expect(`${rel} top=${d.version}`).toBe(`${rel} top=9.9.9`);
      const root0 = d.packages?.['']?.version;
      if (root0 !== undefined) expect(`${rel} pkg0=${root0}`).toBe(`${rel} pkg0=9.9.9`);
    }
  });

  it('手改 lock / package.json 的版本会被判漂移（不许绕开生成链）', () => {
    const dir = tmpTree();
    const lockPath = path.join(dir, 'server/package-lock.json');
    writeFileSync(lockPath, readFileSync(lockPath, 'utf8').replace(/"version": "\d+\.\d+\.\d+"/, '"version": "0.0.1"'), 'utf8');
    const { code, out } = runSync(['--check', `--root=${dir}`]);
    expect(code).toBe(1);
    expect(out).toContain('DRIFT');
    expect(out).toContain('server/package-lock.json');
  });

  it('V1 收紧到 1 处 + 全仓未登记定义点扫描写死在脚本里（防第二个真源）', () => {
    const { out } = runScript();
    const v1 = (JSON.parse(out) as { results: Array<{ check: string; msg: string }> }).results.find((r) => r.check === 'V1');
    expect(v1?.msg).toContain('手写定义点 1 处');
    expect(v1?.msg).toContain('生成物 8 个');
    const src = readFileSync(SCRIPT, 'utf8');
    expect(src).toContain("'ls-files'");
    expect(src).toContain('未登记的手写定义点');
    // 生成物清单只在 SSOT 里声明一次，判据脚本不得内置第二份列表
    expect(src).not.toContain("'server/package-lock.json'");
  });
});
