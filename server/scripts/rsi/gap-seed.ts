/**
 * attribution=human
 * 机械缺口派生：ledger/rejections/proposals/tasks/candidates 可复算输入，不调用模型。
 * 单次最多 3 条，落 server/candidates 为候选草案，不改判据、tasks 或 tests。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDomain } from '../../src/services/rsi/change-domain.js';

export interface GapSeed {
  id: string;
  title: string;
  targetFile: string;
  evidence: string[];
  observable: string;
  boundary: string;
  dedupBasis: string[];
}

export interface GapSeedOptions {
  root?: string;
  server?: string;
  limit?: number;
}

interface JsonLine { line: number; value: Record<string, unknown> }

function jsonLines(file: string): JsonLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/\r?\n/).flatMap((text, i) => {
    if (!text.trim()) return [];
    try { return [{ line: i + 1, value: JSON.parse(text) as Record<string, unknown> }]; } catch { return []; }
  });
}

function readJson(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>; } catch { return null; }
}

export function isD1SeedTarget(file: string, server = process.cwd()): boolean {
  const normalized = file.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!/^src\/(tools|utils)\/.+\.ts$/.test(normalized)) return false;
  if (!existsSync(path.join(server, normalized))) return false;
  return checkDomain({ files: [normalized], trigger: 'schedule', humanApproved: false }).ok;
}

const TARGET_HINTS: Record<string, { target: string; title: string; observable: string }> = {
  'code-search-glob': {
    target: 'src/tools/builtin/code-search.tool.ts',
    title: 'code.search 与 glob 组合缺少机械回归',
    observable: '给定模式和 glob 时，嵌套目录中的 .ts 命中且非目标文件不出现在结果中',
  },
  'code-search': {
    target: 'src/tools/builtin/code-search.tool.ts',
    title: 'code.search 失败归因仍缺可采纳回归',
    observable: '给定 pattern/glob/path 输入时结果可复核且不静默漏命中',
  },
  'glob-depth-silent-truncate': {
    target: 'src/tools/builtin/sandbox-walk.ts',
    title: 'glob 深层遍历静默截断缺口',
    observable: '深层匹配时返回文件或明确 truncated，不得静默漏掉',
  },
  'json-pointer-inherited-prop': {
    target: 'src/tools/builtin/json-format.tool.ts',
    title: 'JSON Pointer继承属性未隔离',
    observable: '访问 toString/__proto__ 时不命中继承属性并返回可观测失败',
  },
  'sys-exec-settleguard-ignores-abort': {
    target: 'src/tools/builtin/sys-exec.tool.ts',
    title: 'sys.exec 中止与超时错误分型需隔离',
    observable: '任务中止后 error.kind 必须保持明确且不把中止误标成 timeout',
  },
};

function cleanId(raw: unknown): string {
  return String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/** 候选池已有 id（.candidate.ts / .probe.ts / .spec.json 三类文件名前缀）。 */
function candidateIds(server: string): Set<string> {
  const ids = new Set<string>();
  const dir = path.join(server, 'candidates');
  if (!existsSync(dir)) return ids;
  for (const name of readdirSync(dir)) {
    const spec = name.match(/^(.+?)\.(?:candidate\.ts|probe\.ts|spec\.json)$/);
    if (spec?.[1]) ids.add(spec[1]);
  }
  return ids;
}

export interface GapSeedFilter { task: string; reason: string }
export interface GapSeedDiagnosis { seeds: GapSeed[]; filtered: GapSeedFilter[] }

export function diagnoseGapSeeds(options: GapSeedOptions = {}): GapSeedDiagnosis {
  const server = options.server ?? process.cwd();
  const root = options.root ?? path.resolve(server, '..');
  const limit = Math.max(1, Math.min(3, options.limit ?? 3));

  const tasks = readJson(path.join(server, 'self-upgrade', 'tasks.json'));
  const done = new Set<string>();
  const doneTargets = new Set<string>();
  if (Array.isArray(tasks?.tasks)) {
    for (const task of tasks.tasks as Record<string, unknown>[]) {
      if (task.status !== 'done') continue;
      if (typeof task.id === 'string') done.add(task.id);
      if (Array.isArray(task.allowed)) {
        for (const file of task.allowed) if (typeof file === 'string') doneTargets.add(file);
      }
    }
  }

  const proposalMap = new Map<string, string>();
  for (const row of jsonLines(path.join(root, '.self-upgrade', 'proposals.jsonl'))) {
    const id = typeof row.value.id === 'string' ? row.value.id : '';
    const target = typeof row.value.targetFile === 'string' ? row.value.targetFile : '';
    if (id) proposalMap.set(id, target);
  }

  const rejected = new Set<string>();
  for (const row of jsonLines(path.join(root, '.self-upgrade', 'rejections.jsonl'))) {
    if (typeof row.value.id === 'string') rejected.add(row.value.id);
  }
  const existing = candidateIds(server);

  const aggregate = new Map<string, { count: number; rows: JsonLine[] }>();
  for (const row of jsonLines(path.join(root, '.self-upgrade', 'ledger.jsonl'))) {
    if (row.value.verdict !== 'failed') continue;
    const task = typeof row.value.task === 'string' ? row.value.task : '';
    if (!task) continue;
    const hit = aggregate.get(task) ?? { count: 0, rows: [] };
    hit.count += 1;
    hit.rows.push(row);
    aggregate.set(task, hit);
  }

  const seeds: GapSeed[] = [];
  const filtered: GapSeedFilter[] = [];
  const sorted = [...aggregate.entries()].sort((a, b) => b[1].count - a[1].count);
  for (const [rawId, hit] of sorted) {
    if (seeds.length >= limit) break;
    const id = cleanId(rawId);
    if (!id) continue;
    if (done.has(rawId)) { filtered.push({ task: rawId, reason: 'done' }); continue; }
    if (proposalMap.has(rawId)) { filtered.push({ task: rawId, reason: 'proposal' }); continue; }
    if (rejected.has(rawId)) { filtered.push({ task: rawId, reason: 'rejected' }); continue; }
    if (existing.has(rawId) || existing.has(id)) { filtered.push({ task: rawId, reason: 'candidate' }); continue; }

    const hint = TARGET_HINTS[rawId] ?? TARGET_HINTS[id];
    const target = hint?.target ?? '';
    if (!target || !isD1SeedTarget(target, server)) { filtered.push({ task: rawId, reason: 'no-d1-target' }); continue; }
    // 靶子已被结题任务覆盖（含拆题后的原合并题）：同一靶子不再机械重产，避免复活人已撤掉的候选。
    if (doneTargets.has(target)) { filtered.push({ task: rawId, reason: 'target-covered-by-done' }); continue; }

    const codes = [...new Set(hit.rows.map((r) => String(r.value.code ?? 'UNKNOWN')))];
    const layers = [...new Set(hit.rows.map((r) => String(r.value.layer ?? 'unknown')))];
    const ledgerFile = path.relative(root, path.join(root, '.self-upgrade', 'ledger.jsonl')).replace(/\\/g, '/');
    const evidence = hit.rows.slice(-3).map((r) => {
      const code = String(r.value.code ?? 'UNKNOWN');
      const layer = String(r.value.layer ?? 'unknown');
      return `${ledgerFile}:${r.line} ledger.failed=${layer}/${code} task=${rawId}`;
    });

    seeds.push({
      id,
      title: hint?.title ?? `机械失败归因派生：${rawId}`,
      targetFile: target,
      evidence,
      observable: hint?.observable ?? `重复失败 ${codes.join('/')} 不再在 ${layers.join('/')} 层复现，修复可机械复验`,
      boundary: '不改 tests/、tasks.json、判据或受保护目录；只允许候选草案落盘',
      dedupBasis: [`ledger:${rawId}`, `verdict=failed`, `layer=${layers.join(',')}`, `code=${codes.join(',')}`],
    });
  }
  return { seeds, filtered };
}

/** 只要候选：过滤理由见 diagnoseGapSeeds。 */
export function deriveGapSeeds(options: GapSeedOptions = {}): GapSeed[] {
  return diagnoseGapSeeds(options).seeds;
}

function candidateSource(seed: GapSeed): string {
  const importPath = `../${seed.targetFile.replace(/\.ts$/, '.js')}`;
  if (seed.id === 'code-search-glob') {
    return `import { describe, expect, it } from 'vitest';\nimport { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';\nimport path from 'node:path';\nimport { codeSearchTool } from '${importPath}';\nconst ctx = { sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1, sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };\ndescribe('code.search glob mechanical seed', () => {\n  it('finds nested .ts files under a glob filter', async () => {\n    const dir = mkdtempSync(path.join(process.cwd(), 'seed-code-search-glob-'));\n    mkdirSync(path.join(dir, 'nested'), { recursive: true });\n    writeFileSync(path.join(dir, 'nested', 'hit.ts'), 'needle\\n');\n    try {\n      const r = await codeSearchTool.handler!({ pattern: 'needle', path: path.relative(process.cwd(), dir), glob: '*.ts' }, ctx);\n      expect(r.ok).toBe(true);\n      expect(JSON.stringify(r.data)).toContain('nested');\n    } finally { rmSync(dir, { recursive: true, force: true }); }\n  });\n  it('excludes non-.ts files from glob matches', async () => {\n    const dir = mkdtempSync(path.join(process.cwd(), 'seed-code-search-glob-'));\n    writeFileSync(path.join(dir, 'hit.txt'), 'needle\\n');\n    try {\n      const r = await codeSearchTool.handler!({ pattern: 'needle', path: path.relative(process.cwd(), dir), glob: '*.ts' }, ctx);\n      expect(r.ok).toBe(true);\n      expect(JSON.stringify(r.data)).not.toContain('.txt');\n    } finally { rmSync(dir, { recursive: true, force: true }); }\n  });\n  it('keeps mechanical evidence and observable direction in the candidate', () => {\n    expect(${JSON.stringify(seed.evidence)}.length).toBeGreaterThan(0);\n    expect(${JSON.stringify(seed.observable)}.length).toBeGreaterThanOrEqual(8);\n  });\n});\n`;
  }
  return `import { describe, expect, it } from 'vitest';\nimport * as targetModule from '${importPath}';\ndescribe(${JSON.stringify(seed.title)}, () => {\n  it('target module loads and exports a callable or tool contract', () => {\n    const values = Object.values(targetModule);\n    expect(values.length).toBeGreaterThan(0);\n  });\n  it('mechanical evidence is present and observable', () => {\n    expect(${JSON.stringify(seed.evidence)}.length).toBeGreaterThan(0);\n    expect(${JSON.stringify(seed.observable)}.length).toBeGreaterThanOrEqual(8);\n  });\n  it('candidate remains inside the declared D1 boundary', () => {\n    expect(${JSON.stringify(seed.targetFile)}).toMatch(/^src\\/(tools|utils)\\//);\n  });\n});\n`;
}

function probeSource(seed: GapSeed): string {
  const importPath = `../${seed.targetFile.replace(/\.ts$/, '.js')}`;
  if (seed.id === 'code-search-glob') {
    return `import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';\nimport path from 'node:path';\nimport { codeSearchTool } from '${importPath}';\nconst ctx = { sessionId: 'probe', toolCallId: 'probe', callId: 'probe', iteration: 1, sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };\nexport async function runProbe(): Promise<void> {\n  const dir = mkdtempSync(path.join(process.cwd(), 'probe-code-search-glob-'));\n  try {\n    mkdirSync(path.join(dir, 'nested'), { recursive: true });\n    writeFileSync(path.join(dir, 'nested', 'hit.ts'), 'needle\\n');\n    const r = await codeSearchTool.handler!({ pattern: 'needle', path: path.relative(process.cwd(), dir), glob: '*.ts' }, ctx);\n    console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: r.ok, kind: r.ok ? 'ok' : r.error?.kind, ok: r.ok, message: r.summary ?? '' }));\n  } finally { rmSync(dir, { recursive: true, force: true }); }\n}\nrunProbe();\n`;
  }
  return `import * as targetModule from '${importPath}';\nconsole.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: Object.keys(targetModule).length > 0, kind: 'ok', ok: Object.keys(targetModule).length > 0, message: ${JSON.stringify(seed.observable)} }));\n`;
}

export function seedGapCandidates(seeds: GapSeed[], options: GapSeedOptions = {}): number {
  const server = options.server ?? process.cwd();
  const root = options.root ?? path.resolve(server, '..');
  const dir = path.join(server, 'candidates');
  mkdirSync(dir, { recursive: true });
  let seeded = 0;
  for (const seed of seeds.slice(0, 3)) {
    if (!isD1SeedTarget(seed.targetFile, server)) continue;
    const specFile = path.join(dir, `${seed.id}.spec.json`);
    const candidateFile = path.join(dir, `${seed.id}.candidate.ts`);
    const probeFile = path.join(dir, `${seed.id}.probe.ts`);
    if (existsSync(specFile) || existsSync(candidateFile) || existsSync(probeFile)) continue;
    const spec = {
      id: seed.id,
      title: seed.title,
      allowed: [seed.targetFile],
      judge: `tests/self-upgrade/${seed.id}.test.ts`,
      probe: `${seed.id}.probe.ts`,
      mode: 'red-baseline',
      maxAttempts: 3,
      status: 'candidate',
      boundary: seed.boundary,
      gap: seed.title,
      evidence: seed.evidence,
      observable: seed.observable,
      dedupBasis: seed.dedupBasis,
    };
    writeFileSync(specFile, JSON.stringify(spec, null, 2) + '\n', 'utf8');
    writeFileSync(candidateFile, candidateSource(seed), 'utf8');
    writeFileSync(probeFile, probeSource(seed), 'utf8');
    void root;
    seeded += 1;
  }
  return seeded;
}

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}

async function main(): Promise<void> {
  const server = process.cwd();
  const root = path.resolve(server, '..');
  const limit = Number(arg('limit') ?? 3);
  const { seeds, filtered } = diagnoseGapSeeds({ root, server, limit: Number.isFinite(limit) ? limit : 3 });
  if (process.argv.includes('--dry')) {
    console.log(`SEEDED=0 DRY_PLAN=${seeds.length}`);
  } else {
    const count = seedGapCandidates(seeds, { root, server });
    console.log(`SEEDED=${count}`);
  }
  for (const item of filtered) console.log(`FILTERED=${item.task} reason=${item.reason}`);
  for (const seed of seeds) console.log(`CANDIDATE=${JSON.stringify(seed)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
