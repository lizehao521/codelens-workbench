/**
 * 判据 · `check-file-size --tighten` 必须带人工理由 + 留审计（R125-C1 / 来源 R124-C3）
 *
 * 缺陷背景（轮 124 立项时发现的残留面）：
 *   R124-C1 已经把根解析修好（`--root=` 优先），于是 `--tighten` 会写到**夹具**上；
 *   但 `--tighten` 本身**仍是无条件的**：谁都能跑一句
 *     node scripts/check-file-size.mjs --tighten
 *   就把 `scripts/file-size-baseline.json` 的 ceiling 下调并落盘，**不留任何理由、不留审计行**。
 *   而同一仓库的兄弟工具 `scripts/reanchor-baseline.mjs` 口径是「改尺子必须带
 *   `--reason="<人工确认理由>"`，缺则 [拒绝] + exit 1」——两把尺子两套规矩，
 *   于是「改基准文件必须留痕」这条约定在棘轮闸上**没有闸门**（缺闸即补闸）。
 *
 * 判据（六条）：
 *  1. 无 `--reason=` 时 `--tighten` 必须**拒绝**（exit 1）+ 清单字节不变（核心安全断言）；
 *  2. 拒绝时的读数必须说清「改尺子」这件事（stdout 不得出现下调计数/已落盘字样）；
 *  3. 带 `--reason=` 时 `--tighten` 正常下调 + 落盘（证明「不写」不是因为「根本不写」）；
 *  4. 带 `--reason=` 落盘时必须**留审计行**：写前备份存在 + 审计 JSONL 追加一条，
 *     含 reason / magnitude / attribution / root / backupPath；
 *  5. `--reason` 为空/纯空白（`--reason=` 或 `--reason=   `）必须拒绝（防用空理由绕过）；
 *  6. 不传 `--tighten` 时**不得**要求 `--reason=`（只读体检路径不许被新增闸误杀）。
 *
 * 注：全部在临时夹具里跑，不碰真实 `scripts/file-size-baseline.json`（R124-C1 的教训）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = join(ROOT, 'scripts', 'check-file-size.mjs');

/** 在临时目录里造一棵「假仓库」：两件文件 + 一份棘轮清单（mid 的 ceiling 高于实测，可被 --tighten 下调）。 */
function makeFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codelens-r125-reason-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'server', 'src'), { recursive: true });
  const big = Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'big.ts'), big, 'utf8');
  const mid = Array.from({ length: 350 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'mid.ts'), mid, 'utf8');
  const measured = big.split('\n').length;
  writeFileSync(
    join(dir, 'scripts', 'file-size-baseline.json'),
    `${JSON.stringify(
      {
        limit: 300,
        entries: [
          { file: 'server/src/big.ts', ceiling: measured },
          { file: 'server/src/mid.ts', ceiling: 400 },
        ],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return dir;
}

const runGate = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [GATE, ...args], { cwd, encoding: 'utf8', timeout: 120000 });

const baselineOf = (dir: string) => join(dir, 'scripts', 'file-size-baseline.json');

describe('R125-C1 · --tighten 必须带 --reason 人工理由 + 留审计（来源 R124-C3）', () => {
  it('① 无 --reason= 时 --tighten 必须拒绝（exit 1）且清单字节不变', () => {
    const dir = makeFixture();
    try {
      const before = readFileSync(baselineOf(dir), 'utf8');
      const r = runGate(['--tighten', '--root=' + dir], dir);
      expect(r.status).toBe(1);
      expect(readFileSync(baselineOf(dir), 'utf8')).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('② 拒绝时必须说清「改尺子」且不得出现已落盘字样（判别力断言）', () => {
    const dir = makeFixture();
    try {
      const r = runGate(['--tighten', '--root=' + dir], dir);
      expect(r.stderr).toContain('--reason');
      expect(r.stdout).not.toContain('已下调');
      expect(r.stdout).not.toContain('[PASS]');
      // 拒绝不等于「什么都没做」之外的读法：不得有下调明细行
      expect(r.stdout).not.toContain('下调 server/src/mid.ts');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('③ 带 --reason= 时 --tighten 正常下调并落盘', () => {
    const dir = makeFixture();
    try {
      const r = runGate(['--tighten', '--reason=夹具验证：mid.ts 已缩到 350 行', '--root=' + dir], dir);
      expect(r.status).toBe(0);
      const after = JSON.parse(readFileSync(baselineOf(dir), 'utf8'));
      const mid = after.entries.find((e: { file: string }) => e.file === 'server/src/mid.ts');
      const measured = readFileSync(join(dir, 'server', 'src', 'mid.ts'), 'utf8').split('\n').length;
      expect(mid.ceiling).toBe(measured);
      expect(mid.ceiling).toBeLessThan(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('④ 落盘必须留审计：写前备份存在 + 审计 JSONL 追加一条（含 reason/magnitude/attribution/root/backupPath）', () => {
    const dir = makeFixture();
    try {
      const reason = '夹具验证：mid.ts 已缩到 350 行，尺子可下调';
      const r = runGate(['--tighten', '--reason=' + reason, '--root=' + dir], dir);
      expect(r.status).toBe(0);
      const auditPath = join(dir, 'scripts', 'file-size-audit.jsonl');
      expect(existsSync(auditPath)).toBe(true);
      const lines = readFileSync(auditPath, 'utf8').trim().split('\n');
      expect(lines.length).toBe(1);
      const audit = JSON.parse(lines[0]);
      expect(audit.reason).toBe(reason);
      expect(audit.attribution).toBe('human');
      expect(audit.magnitude?.lowered).toBe(1);
      expect(audit.root).toBe(dir);
      expect(audit.rootSource).toBe('explicit');
      expect(audit.cwd).toBe(dir);
      expect(typeof audit.backupPath).toBe('string');
      expect(existsSync(audit.backupPath)).toBe(true);
      // 备份是写前内容：mid 的 ceiling 仍是 400
      const backup = JSON.parse(readFileSync(audit.backupPath, 'utf8'));
      expect(backup.entries.find((e: { file: string }) => e.file === 'server/src/mid.ts').ceiling).toBe(400);
      // 审计目录里出现 .bak 备份文件
      const baks = readdirSync(join(dir, 'scripts')).filter((n) => n.includes('file-size-baseline.json.bak'));
      expect(baks.length).toBeGreaterThanOrEqual(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('⑤ --reason 为空或纯空白必须拒绝（防空理由绕过）', () => {
    for (const bad of ['--reason=', '--reason=   ']) {
      const dir = makeFixture();
      try {
        const before = readFileSync(baselineOf(dir), 'utf8');
        const r = runGate(['--tighten', bad, '--root=' + dir], dir);
        expect(r.status).toBe(1);
        expect(readFileSync(baselineOf(dir), 'utf8')).toBe(before);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('⑥ 只读体检路径不得被新增闸误杀（不传 --tighten 时不需要 --reason=）', () => {
    const dir = makeFixture();
    try {
      const r = runGate(['--root=' + dir], dir);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('存量豁免 2 件');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
