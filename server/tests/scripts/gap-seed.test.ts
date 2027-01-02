/**
 * attribution=human
 * 机械缺口→候选草案判据：不靠模型灵感，D1 靶过滤、去重、上限、结构完整。
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deriveGapSeeds, diagnoseGapSeeds, isD1SeedTarget, seedGapCandidates, type GapSeed } from '../../scripts/rsi/gap-seed.js';

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'codelens-gap-seed-'));
  const server = path.join(root, 'server');
  mkdirSync(path.join(server, 'self-upgrade'), { recursive: true });
  mkdirSync(path.join(root, '.self-upgrade'), { recursive: true });
  mkdirSync(path.join(server, 'candidates'), { recursive: true });
  mkdirSync(path.join(server, 'src', 'tools', 'builtin'), { recursive: true });
  mkdirSync(path.join(server, 'src', 'services'), { recursive: true });
  writeFileSync(path.join(server, 'src', 'services', 'bad.ts'), 'export const bad = true;\n');
  writeFileSync(path.join(server, 'self-upgrade', 'tasks.json'), JSON.stringify({ tasks: [{ id: 'done-gap', status: 'done', allowed: ['src/tools/builtin/code-search.tool.ts'] }] }));
  writeFileSync(path.join(root, '.self-upgrade', 'ledger.jsonl'), JSON.stringify({ verdict: 'failed', task: 'ledger-gap', layer: 'implementation', code: 'BEHAVIOR_WRONG', at: '2027-01-02T00:00:00Z' }) + '\n');
  writeFileSync(path.join(root, '.self-upgrade', 'rejections.jsonl'), JSON.stringify({ id: 'rejected-gap', stage: 'adopt-a3', code: 'A3_NOT_RED' }) + '\n');
  writeFileSync(path.join(root, '.self-upgrade', 'proposals.jsonl'), JSON.stringify({ id: 'ledger-gap', targetFile: 'src/tools/builtin/code-search.tool.ts', observable: '机械复验可观察行为' }) + '\n');
  writeFileSync(path.join(server, 'src', 'tools', 'builtin', 'code-search.tool.ts'), 'export const codeSearchTool = { name: "code.search" };\n');
  for (const leaf of ['json-format.tool.ts', 'sandbox-walk.ts', 'sys-exec.tool.ts']) {
    writeFileSync(path.join(server, 'src', 'tools', 'builtin', leaf), 'export const placeholder = true;\n');
  }
  return { root, server };
}

describe('机械缺口候选派生', () => {
  it('只保留 D1 靶文件', () => {
    const f = fixture();
    try {
      expect(isD1SeedTarget('src/tools/builtin/code-search.tool.ts', f.server)).toBe(true);
      expect(isD1SeedTarget('src/services/bad.ts', f.server)).toBe(false);
      expect(isD1SeedTarget('tests/self-upgrade/bad.test.ts', f.server)).toBe(false);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });

  it('done / proposal / rejected / 已存在候选均去重', () => {
    const f = fixture();
    try {
      writeFileSync(path.join(f.server, 'candidates', 'existing-gap.spec.json'), JSON.stringify({ id: 'existing-gap' }));
      const proposalFile = path.join(f.root, '.self-upgrade', 'proposals.jsonl');
      writeFileSync(proposalFile, JSON.stringify({ id: 'done-gap', targetFile: 'src/tools/builtin/code-search.tool.ts' }) + '\\n' + JSON.stringify({ id: 'ledger-gap', targetFile: 'src/tools/builtin/code-search.tool.ts' }) + '\\n');
      const seeds = deriveGapSeeds({ root: f.root, server: f.server, limit: 3 });
      expect(seeds.every((s) => s.id !== 'done-gap')).toBe(true);
      expect(seeds.every((s) => s.id !== 'rejected-gap')).toBe(true);
      expect(seeds.every((s) => s.id !== 'ledger-gap')).toBe(true);
      expect(seeds.every((s) => s.id !== 'existing-gap')).toBe(true);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });

  it('一次最多 3 条且结构完整（命中 D1 靶的缺口）', () => {
    const f = fixture();
    try {
      const ids = ['json-pointer-inherited-prop', 'json-pointer-inherited-prop', 'glob-depth-silent-truncate', 'sys-exec-settleguard-ignores-abort'];
      writeFileSync(path.join(f.root, '.self-upgrade', 'ledger.jsonl'), ids.map((task, i) => JSON.stringify({
        verdict: 'failed', task, layer: 'implementation', code: 'BEHAVIOR_WRONG', at: `2027-01-02T00:00:0${i}Z`,
      })).join('\n') + '\n');
      const seeds = deriveGapSeeds({ root: f.root, server: f.server, limit: 3 });
      expect(seeds.length).toBe(3);
      for (const s of seeds) {
        expect(s.id).toMatch(/^[a-z0-9][a-z0-9-]{2,40}$/);
        expect(s.title.length).toBeGreaterThanOrEqual(4);
        expect(s.targetFile).toMatch(/^src\/(tools|utils)\//);
        expect(s.evidence.length).toBeGreaterThan(0);
        expect(s.observable.length).toBeGreaterThanOrEqual(8);
        expect(s.dedupBasis.length).toBeGreaterThan(0);
      }
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });

  it('靶子已被结题任务覆盖的缺口不重产（拆题后不复活）', () => {
    const f = fixture();
    try {
      writeFileSync(path.join(f.root, '.self-upgrade', 'ledger.jsonl'), JSON.stringify({
        verdict: 'failed', task: 'code-search-glob', layer: 'implementation', code: 'BEHAVIOR_WRONG', at: '2027-01-02T00:00:00Z',
      }) + '\n');
      const diag = diagnoseGapSeeds({ root: f.root, server: f.server, limit: 3 });
      expect(diag.seeds.map((s) => s.id)).not.toContain('code-search-glob');
      expect(diag.filtered).toContainEqual({ task: 'code-search-glob', reason: 'target-covered-by-done' });
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });

  it('落盘幂等且 SEEDED=0 不重复产候选', () => {
    const f = fixture();
    try {
      const seed: GapSeed = {
        id: 'mechanical-gap',
        title: '机械派生缺口候选',
        targetFile: 'src/tools/builtin/code-search.tool.ts',
        evidence: ['.self-upgrade/ledger.jsonl:1 ledger.failed=implementation/BEHAVIOR_WRONG'],
        observable: '给定输入应可观察到修复后的行为',
        boundary: '不改判据、不改受保护目录',
        dedupBasis: ['ledger:mechanical-gap'],
      };
      const first = seedGapCandidates([seed], { root: f.root, server: f.server });
      const second = seedGapCandidates([seed], { root: f.root, server: f.server });
      expect(first).toBe(1);
      expect(second).toBe(0);
    } finally {
      rmSync(f.root, { recursive: true, force: true });
    }
  });
});
