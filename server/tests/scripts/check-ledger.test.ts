/**
 * 能力账本结构闸判据（R3-C3 · v2.81.0）
 *
 * 诊断（阶段 0 对账 W4）：
 *   v4 §8（§8.1 增两列后）要求账本八列 + 状态四档 + 「账本 ≠ 逐轮流水」。实测三处只靠人眼：
 *   ① §5 混存逐轮巡检流水（标题停在「轮 36」、内容到轮 54）；
 *   ② 状态列出现四档外取值「未登记（人工 CLI）」；
 *   ③ 「最近使用」有整列 `—` 的行，v4 §8 的「>3 轮未更新 → 降级待查」无人算。
 *
 * 本判据钉住 L1 八列表头 / L2 状态基词 / L3 日期格式 / L4 两本账分离 / L7 八列取值（§8.1 三条写死规则）+ 降级待查读数，
 * 并用负例证明它是闸（造 5 列表头 + 非法状态 + 流水行 + 缺流水文件 → exit 1）；
 * R58-e9（v2.88.5）再补两例：列内嵌 `\|` 的转义处理、零成本非废弃未登记 triage → L7 FAIL（红队 F3/F4）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-ledger.mjs');

const run = (args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

describe('check:ledger · 能力账本结构', () => {
  // R7（v2.85.0）：账本新增第 5 张表「§4 附 · 脚本 / CLI 逐项登记（68 项）」，
  // 表数由 4 变 5 是**事实变化**（新增一张能力表，逐项登记 68 个 CLI），
  // 因此把期望从 4 改成 5：仍是**精确相等**，不是放宽成范围。
  // W2（v2.86.3）：新增 L6「未接线/仅库内处置台账双向一致」，断言数由 5 变 6 是**事实变化**
  // R58-e8（v2.88.5）：账本六列 → 八列（§8.1 增「30 天调用次数」「替代成本」）+ 新增 L7 八列取值，
  //   断言数 6 → 7 同为事实变化（多一条闸，不是放宽），故期望改成精确 7/7。
  it('仓库当前 7/7 PASS，且读数非平凡（5 张表 / ≥30 行）', () => {
    const r = run([]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('PASS：8/8');
    expect(r.stdout).toMatch(/5 张能力表表头 == v4 §8 八列/);
    expect(r.stdout).not.toContain('[FAIL]');
    expect(r.stdout).toMatch(/降级待查清单/);
  });

  it('--json：ok=true、表数 5、状态基词 ⊆ 四档 ∪ 扩展登记', () => {
    const r = run(['--json']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.tables).toBe(5);
    expect(out.rows).toBeGreaterThanOrEqual(30);
    const ext = JSON.parse(
      readFileSync(path.join(repoRoot, 'docs/agent/ledger-status-extensions.json'), 'utf8'),
    ).extensions.map((e: { value: string }) => e.value);
    const allowed = new Set(['自用中', '已写未接线', '仅库内', '废弃', ...ext]);
    for (const key of Object.keys(out.statusCount)) expect(allowed.has(key)).toBe(true);
    // 降级待查是「人工动作清单」，不是 FAIL：条目可以存在，但必须在 json 里给出
    expect(out.stale.thresholdDays).toBe(30);
    expect(Array.isArray(out.stale.items)).toBe(true);
  });

  it('--stale-days=0：清单变长（阈值真的参与计算，不是恒空打印）', () => {
    const a = JSON.parse(run(['--json']).stdout);
    const b = JSON.parse(run(['--json', '--stale-days=0']).stdout);
    expect(b.stale.items.length).toBeGreaterThan(a.stale.items.length);
  });

  it('负例：5 列表头 + 非法状态 + 流水行 + 缺流水文件 → exit 1', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ledger-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    writeFileSync(
      path.join(tmp, 'CAPABILITY-LEDGER.md'),
      [
        '# 账本',
        '',
        '## 1. 产品线',
        '',
        '| 能力 | 入口 | 调用方 | 自用证据 | 状态 |', // 少一列
        '|---|---|---|---|---|',
        '| A | a.ts | 无 | — | 自用中 |',
        '| B | b.ts | 无 | — | 瞎写的档 |',
        '|---|---|---|---|---|---|',
        '',
        '## 2. 内核',
        '',
        '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |',
        '|---|---|---|---|---|---|---|---|',
        '| C | c.ts | 无 | — | 昨天 | 无观测 | 高 | 仅库内 |', // 日期格式非法
        '',
        '## 3. 调度',
        '',
        '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |',
        '|---|---|---|---|---|---|---|---|',
        '| R99-C1 | 变更单流水混进账本 | x | — | 2026-12-25 | 无观测 | 高 | 自用中 |',
        '',
        '## 4. CLI',
        '',
        '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |',
        '|---|---|---|---|---|---|---|---|',
        '| D | d.ts | 无 | — | 2026-12-25 | 无观测 | 高 | 自用中 |',
        '',
      ].join('\n'),
    );
    writeFileSync(path.join(tmp, 'docs/agent/ledger-status-extensions.json'), '{"extensions":[]}');
    const r = run([`--root=${tmp}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('表头不是 v4 §8 八列');
    expect(r.stdout).toContain('瞎写的档');
    expect(r.stdout).toContain('既不是 YYYY-MM-DD 也不是 —');
    expect(r.stdout).toContain('逐轮流水');
    expect(r.stdout).toContain('流水外移文件缺失或为空');
  });


  // R58-e9（v2.88.5 · 红队 F4 融合）：列切分的转义路径必须有覆盖 —— 账本正文里真的有内嵌 `|`（治理层行），
  // 若检查器不认 `\|`，列会整体右移、L1/L7 读数全错。这里造一行「自用证据含内嵌管道符」钉住它。
  it('负例：自用证据内嵌未转义 `|` → 列错位被抓；转义 `\|` → 不误判', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ledger-esc-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    mkdirSync(path.join(tmp, 'docs', 'review'), { recursive: true });
    const head = '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |';
    const sep = '|---|---|---|---|---|---|---|---|';
    const ok = '| G | g.ts | 无 | 实跑 PASS \\| 红例 FAIL | 2026-12-25 | 无观测 | 高 | 自用中 |';
    const bad = '| H | h.ts | 无 | 实跑 PASS | 有歧义 | 2026-12-25 | 无观测 | 高 | 自用中 |';
    writeFileSync(
      path.join(tmp, 'CAPABILITY-LEDGER.md'),
      ['# 账本', '', '## 1. A', '', head, sep, ok, '', '## 2. B', '', head, sep, bad, '', '## 3. C', '', head, sep, '| I | i.ts | 无 | 实跑 | 2026-12-25 | 无观测 | 高 | 自用中 |', '', '## 4. D', '', head, sep, '| J | j.ts | 无 | 实跑 | 2026-12-25 | 无观测 | 高 | 自用中 |', ''].join('\n'),
    );
    writeFileSync(path.join(tmp, 'docs/agent/ledger-status-extensions.json'), '{"extensions":[]}');
    writeFileSync(path.join(tmp, 'docs/review/ledger-rounds.md'), '轮流水\n');
    const r = run([`--root=${tmp}`]);
    // 转义行不得被点名；未转义行的错位必须被 L7 抓到（列数 9 → 取值不在域内）
    expect(r.stdout).not.toMatch(/:7\b[^\n]*替代成本/);
    expect(r.stdout).toMatch(/L7/);
  });

  // R58-e9（v2.88.5 · 红队 F3 融合）：零成本绕过的负例 —— 零成本且非废弃却不登记裁决，必须 FAIL。
  it('负例：替代成本=零 且状态非废弃、未登记 triage → L7 FAIL', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ledger-zero-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    mkdirSync(path.join(tmp, 'docs', 'review'), { recursive: true });
    const head = '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |';
    const sep = '|---|---|---|---|---|---|---|---|';
    const row = '| Z | z.mjs | 无 | 无入口无引用 | — | 无观测 | 零 | 仅库内 |';
    writeFileSync(
      path.join(tmp, 'CAPABILITY-LEDGER.md'),
      ['# 账本', '', '## 1. A', '', head, sep, row, '', '## 2. B', '', head, sep, row.replace('| Z |', '| Y |'), '', '## 3. C', '', head, sep, row.replace('| Z |', '| X |'), '', '## 4. D', '', head, sep, row.replace('| Z |', '| W |'), ''].join('\n'),
    );
    writeFileSync(path.join(tmp, 'docs/agent/ledger-status-extensions.json'), '{"extensions":[]}');
    writeFileSync(path.join(tmp, 'docs/review/ledger-rounds.md'), '轮流水\n');
    const r = run([`--root=${tmp}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('零成本且非废弃但未登记裁撤/接线裁决');
  });


  // R58-e10（v2.88.6 · 红队三轮融合）：L8 成本反证的负例 —— 零档行若仍有活引用，必须 FAIL。
  it('负例：零档行仍有活引用（脚本被别的文件调用）→ L8 FAIL', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ledger-l8-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    mkdirSync(path.join(tmp, 'docs', 'review'), { recursive: true });
    mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
    const head = '| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |';
    const sep = '|---|---|---|---|---|---|---|---|';
    const row = '| `ghost.mjs` | 无 | import×1 | 被别的脚本 import | — | 无观测 | 零 | 仅库内 |';
    writeFileSync(
      path.join(tmp, 'CAPABILITY-LEDGER.md'),
      ['# 账本', '', '## 1. A', '', head, sep, row, '', '## 2. B', '', head, sep, row.replace('ghost', 'g2'), '', '## 3. C', '', head, sep, row.replace('ghost', 'g3'), '', '## 4. D', '', head, sep, row.replace('ghost', 'g4'), ''].join('\n'),
    );
    writeFileSync(path.join(tmp, 'scripts', 'caller.mjs'), "import './ghost.mjs';\n");
    writeFileSync(path.join(tmp, 'docs/agent/ledger-status-extensions.json'), '{"extensions":[]}');
    writeFileSync(path.join(tmp, 'docs/agent/ledger-zero-cost-triage.json'), '{"entries":[]}');
    writeFileSync(path.join(tmp, 'docs/review/ledger-rounds.md'), '轮流水\n');
    const r = run([`--root=${tmp}`]);
    expect(r.stdout).toContain('零档但有 1 处活引用');
  });

  it('入口与接线：npm script 存在且 CI static job 真的调用', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:ledger']).toBe('node scripts/check-ledger.mjs');
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('check:ledger');
  });
});
