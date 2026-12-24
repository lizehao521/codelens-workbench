/**
 * post-sync-verify 布局 characterization 快照（轮 6 · R6-C15 · 重构等价证据）。
 *
 * C15 把各检查器的 sandboxRoot 归一化收敛到 resolveRepoRoot（repo-layout.ts）。
 * 本文件在**合成仓库根沙箱**（确定性 fixture，含 server/ tests/ scripts/ docs/ 等）
 * 上跑 checkBaseline / checkDeliverables / checkWorkbench，把「编号/结论/备注/实证路径」
 * 归一化后与 golden 快照逐字段比对：
 *   - 重构前首次运行生成快照（记录基线）；
 *   - 重构后必须与快照完全一致（零行为变化）。
 * 说明：红线记录的备注含受保护文件哈希比对结果，随工作树改动变化，不纳入快照
 *       （其结论在合成沙箱下由 tasks.json 缺失这一事实决定，已被独立断言覆盖）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBaseline } from '../src/services/post-sync-verify/baseline-verifier.js';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import type { CheckerContext, CompletedItem, VerificationRecord } from '../src/services/post-sync-verify/types.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = path.join(HERE, 'post-sync-verify.layout-snapshot.json');

const FIVE_COMPLETED: CompletedItem[] = [
  { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
  { category: '落地模块', rawText: '落地模块', sectionRef: '2.2' },
  { category: '验收基线', rawText: '验收基线', sectionRef: '2.3' },
  { category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' },
  { category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' },
];

const VIEWS = ['Dashboard.tsx', 'Timeline.tsx', 'DuelBoard.tsx', 'ProbePipeline.tsx', 'OpsConsole.tsx', 'DecisionsView.tsx', 'RoundDetail.tsx'];
const ENDPOINTS = ['/agent-runs', '/pipeline-events', '/candidates', '/health', '/parse-verdict', '/import-verdict', '/build-taskbook', '/dispatch-preview', '/candidates/:id/status', '/reseed'];

let sandboxRoot: string;

function writeRel(rel: string, content: string): void {
  const full = path.join(sandboxRoot, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf-8');
}

/** 构造确定性的「仓库根形态」合成沙箱。 */
function buildSandbox(): void {
  writeRel(path.join('server', 'candidates', 'a1-demo.candidate.ts'), '// candidate');
  writeRel(path.join('server', 'src', 'services', 'governance', 'permission-contract.ts'), '// contract');
  writeRel(path.join('server', 'src', 'services', 'tools', 'security-gateway.ts'), '// gateway');
  writeRel(path.join('tests', 'self-upgrade', 'gate.test.ts'), '// test');
  writeRel(path.join('scripts', 'file-size-baseline.json'), JSON.stringify({ ceiling: {} }));
  writeRel(path.join('scripts', 'typecheck-gate.mjs'), '// typecheck\n');
  writeRel('tsconfig.json', '{}');
  writeRel(path.join('docs', 'audit', 'codelens-rsi-loop', 'codelens-a1-verdict.md'), '# A-1\n裁决：通过\n');
  const rows = Array.from({ length: 46 }, (_, i) => `| D-${String(i + 1).padStart(2, '0')} | 决策 ${i + 1} |`).join('\n');
  writeRel(path.join('docs', 'audit', 'codelens-rsi-loop', 'codelens-decisions-log.md'), `# 决策日志\n\n| 编号 | 内容 |\n|---|---|\n${rows}\n`);
  writeRel(path.join('codelens-evolution-workbench', 'client', 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0', vite: '^6.0.0' } }));
  for (const v of VIEWS) writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'components', v), '// view');
  writeRel(path.join('codelens-evolution-workbench', 'server', 'package.json'), JSON.stringify({ dependencies: { express: '^4.19.0' } }));
  writeRel(path.join('codelens-evolution-workbench', 'server', 'src', 'index.ts'), "import 'node:sqlite';\n");
  writeRel(
    path.join('codelens-evolution-workbench', 'server', 'src', 'ops-router.ts'),
    ENDPOINTS.map((p) => `opsRouter.get('${p}', (_req, res) => { res.json({}); });`).join('\n'),
  );
}

/** 归一化：去掉机器相关沙箱绝对路径与动态时间戳，只留布局语义字段。 */
function normalize(records: readonly VerificationRecord[]): Array<{ 编号: string; 结论: string; 备注: string; 实证路径: string }> {
  return records
    .filter((r) => r.编号 !== '已完成-基线-红线')
    .map((r) => ({
      编号: r.编号,
      结论: r.结论,
      备注: slash(r.备注.split(sandboxRoot).join('<ROOT>')),
      实证路径: slash(r.实证路径.split(sandboxRoot).join('<ROOT>')),
    }));
}

/**
 * 分隔符归一化（2026-12-25 漂移修正）：golden 快照首次生成于 Windows（实证路径为
 * `\` 分隔），在 Linux/CI 上运行必然逐字节不等 —— 这不是布局变更，是平台差异。
 * 本项只把 `\` 折成 `/`，字段集合与取值仍逐字段严格比对（不放宽断言）。
 */
function slash(v: string): string {
  return v.replaceAll('\\', '/');
}

/** 对快照结构递归做同样的分隔符归一化，保证 Windows 生成的 golden 在 Linux 上可比。 */
function slashAll<T>(v: T): T {
  if (typeof v === 'string') return slash(v) as unknown as T;
  if (Array.isArray(v)) return v.map((x) => slashAll(x)) as unknown as T;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, slashAll(x)])) as unknown as T;
  }
  return v;
}

async function signature(): Promise<Record<string, unknown>> {
  const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
  return {
    baseline: normalize(await checkBaseline([], ctx)),
    deliverables: normalize(await checkDeliverables(FIVE_COMPLETED, ctx)),
    workbench: normalize(await checkWorkbench([FIVE_COMPLETED[3]!], ctx)),
  };
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-layout-'));
  buildSandbox();
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C15 布局 characterization 快照（合成仓库根沙箱）', () => {
  it('checkBaseline / checkDeliverables / checkWorkbench 逐字段等于 golden 快照', async () => {
    const sig = await signature();
    if (!existsSync(SNAPSHOT_PATH)) {
      // 首次运行（重构前）生成 golden 快照
      writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(sig, null, 2)}\n`, 'utf-8');
    }
    const golden = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf-8')) as unknown;
    // 两侧同样做分隔符归一化后再逐字段比对（Windows 生成的 golden 与 Linux 运行时等价）
    expect(slashAll(sig)).toEqual(slashAll(golden));
  });

  it('合成沙箱下各检查器结论符合布局预期（防快照内容整体失真）', async () => {
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const baseline = await checkBaseline([], ctx);
    const byId = new Map(baseline.map((r) => [r.编号, r]));
    expect(byId.get('已完成-基线-typecheck')!.结论).toBe('验证通过');
    expect(byId.get('已完成-基线-行数棘轮')!.结论).toBe('验证通过');
    expect(byId.get('已完成-基线-写真探针')!.结论).toBe('验证通过');
    expect(byId.get('已完成-基线-全量vitest')!.结论).toBe('待验证');
    const workbench = await checkWorkbench([FIVE_COMPLETED[3]!], ctx);
    const wbById = new Map(workbench.map((r) => [r.编号, r]));
    // R7·R6-NEW-1：真实 workbench 版本串带 caret（^19 / ^6 / ^4）现按主版本号解析 →
    // 前端/后端验证通过（旧 startsWith('19'|'4') 恒「待验证」的假红已修）。
    expect(wbById.get('已完成-工作台-前端')!.结论).toBe('验证通过');
    expect(wbById.get('已完成-工作台-后端')!.结论).toBe('验证通过');
    expect(wbById.get('已完成-工作台-端点')!.结论).toBe('验证通过');
    expect(wbById.get('已完成-工作台-数据源')!.结论).toBe('待验证');
  });
});
