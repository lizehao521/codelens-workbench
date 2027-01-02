/**
 * R149-B3 characterization：rsi-bridge.service.ts 抽出 rsi-bridge-{types,parse,anchor,evidence,rows}.ts。
 * 锁住：纯函数行为等价（可独立复算）、子行拼装口径不变、service 同名 re-export、新模块 ≤300 行。
 * attribution=human（server/src 与 tests 属人所有）。
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { averageVerdicts, extractMetrics, type RsiBridgeResult } from '../src/services/rsi/rsi-bridge.service.js';
import { parseExitCode } from '../src/services/rsi/rsi-bridge-parse.js';
import { buildAnchorRecord, readPrevAnchorHash } from '../src/services/rsi/rsi-bridge-anchor.js';
import {
  applySuiteFloor,
  buildEvidenceBody,
  evidenceArtifact,
  evidenceDigest,
  withDeepVerdict,
} from '../src/services/rsi/rsi-bridge-evidence.js';
import { groupRecentVerdicts, toStoredVerdict, toRecentVerdict } from '../src/services/rsi/rsi-bridge-rows.js';
import { canonicalJson } from '../src/services/rsi/ledger-verify.js';
import type { CriterionVerdict } from '../src/services/judge/types.js';
import type { RsiManifest } from '../src/services/rsi/manifest-builder.js';

const SERVER = path.resolve(process.cwd());
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const V = (p: Partial<CriterionVerdict>): CriterionVerdict => ({ layer: 'L1', criterion: 'c', status: 'pass', ...p });

describe('R149-B3 rsi-bridge 拆分', () => {
  it('parseExitCode 六态映射与兜底原样', () => {
    expect(parseExitCode(0)).toBe('improved');
    expect(parseExitCode(1)).toBe('not_improved');
    expect(parseExitCode(2)).toBe('refused');
    expect(parseExitCode(3)).toBe('undecidable');
    expect(parseExitCode(null)).toBe('error');
    expect(parseExitCode(9)).toBe('error');
  });

  it('averageVerdicts / extractMetrics 仍从 service 同名导出（消费方路径零变化）', () => {
    expect(typeof averageVerdicts).toBe('function');
    expect(typeof extractMetrics).toBe('function');
    const one = [V({ criterion: 'a', status: 'pass', score: 1 })];
    expect(averageVerdicts([one])).toBe(one);
    expect(extractMetrics('  · 延迟：12 → 8（变好=true）')).toEqual([
      { metric: '延迟', before: 12, after: 8, better: true },
    ]);
  });

  it('buildAnchorRecord：anchor_hash / evidence_hash 可独立复算（哈希链口径不变）', () => {
    const manifest = { producer: 'p', generation: 2 } as unknown as RsiManifest;
    const prevManifest = { producer: 'p', generation: 1 } as unknown as RsiManifest;
    const result: RsiBridgeResult = {
      state: 'improved', exitCode: 0, reasons: ['r1'], metrics: [{ metric: 'm', before: 1, after: 2, better: true }],
      reportRaw: 'raw', ledgerPath: '/tmp/x.jsonl',
    };
    const ts = 1700000000000;
    const anchor = buildAnchorRecord({ generation: 2, producer: 'p', manifest, prevManifest, result, prevAnchorHash: 'abc', ts }) as Record<string, any>;
    const manifestHash = sha(JSON.stringify(manifest));
    const prevManifestHash = sha(JSON.stringify(prevManifest));
    const evidenceHash = sha(canonicalJson(anchor.evidence));
    expect(anchor.type).toBe('anchor');
    expect(anchor.hash_version).toBe(2);
    expect(anchor.prev_anchor_hash).toBe('abc');
    expect(anchor.manifest_hash).toBe(manifestHash);
    expect(anchor.prev_manifest_hash).toBe(prevManifestHash);
    expect(anchor.evidence_hash).toBe(evidenceHash);
    expect(anchor.anchor_hash).toBe(
      sha(canonicalJson({
        prev_anchor: 'abc', manifest_hash: manifestHash, prev_manifest_hash: prevManifestHash,
        evidence_hash: evidenceHash, verdict: 'improved', exit_code: 0, generation: 2, timestamp: ts,
      })),
    );
    expect(anchor.evidence).toMatchObject({ gen: 2, producer: 'p', verdict: 'improved', exit_code: 0, reasons: ['r1'], report_raw: 'raw' });
  });

  it('readPrevAnchorHash 只认最后一条 anchor 行；非 anchor / 空 → null；坏 JSON 抛出', () => {
    expect(readPrevAnchorHash('{"type":"anchor","anchor_hash":"h1"}\n')).toBe('h1');
    expect(readPrevAnchorHash('{"type":"anchor","anchor_hash":"h1"}\n{"type":"metric","x":1}\n')).toBeNull();
    expect(readPrevAnchorHash('')).toBeNull();
    expect(() => readPrevAnchorHash('{bad json')).toThrow();
  });

  it('withDeepVerdict：合法深判拼 L2 semantic.completion 子行，非法 verdict 原样返回', () => {
    const base = [V({ criterion: 'a' })];
    const out = withDeepVerdict(base, { verdict: 'pass', score: 0.75 });
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({
      layer: 'L2', criterion: 'semantic.completion', status: 'pass', score: 0.75, detail: '深判 score=0.750',
    });
    expect(withDeepVerdict(base, { verdict: 'maybe', score: 1 })).toBe(base);
    expect(withDeepVerdict(base, undefined)).toBe(base);
  });

  it('applySuiteFloor：首代读套件确立基线；带 prev 代缺证据 → unexec；有基线回退 → fail', async () => {
    const suitesVerdict = (suites: Array<{ id: string; passed: number; total: number }>) =>
      [V({ criterion: 'task.test_pass_rate', data: { suites } })] as CriterionVerdict[];

    const baseSuites = [{ id: 'a', passed: 5, total: 5 }];
    const fresh = await applySuiteFloor(suitesVerdict(baseSuites), { rsiDir: '/nonexistent', sessionId: 's', prevGeneration: 0 });
    expect(fresh).toHaveLength(2);
    expect(fresh[1]).toMatchObject({ layer: 'L1', criterion: 'task.suite_floor', status: 'pass', score: 1 });
    const noSuites = [V({ criterion: 'x' })];
    expect(await applySuiteFloor(noSuites, { rsiDir: '/nonexistent', sessionId: 's', prevGeneration: 0 })).toBe(noSuites);

    const dir = mkdtempSync(path.join(tmpdir(), 'rsi-floor-'));
    const missing = await applySuiteFloor(suitesVerdict(baseSuites), { rsiDir: dir, sessionId: 's', prevGeneration: 1 });
    expect(missing).toHaveLength(2);
    expect(missing[1]).toMatchObject({ criterion: 'task.suite_floor', status: 'unexec' });
    expect(String(missing[1].detail)).toContain('无可用的套件明细');

    writeFileSync(path.join(dir, 's-gen1-evidence.json'), JSON.stringify({ verdicts: suitesVerdict(baseSuites) }), 'utf8');
    const regressed = await applySuiteFloor(suitesVerdict([{ id: 'a', passed: 3, total: 5 }]), { rsiDir: dir, sessionId: 's', prevGeneration: 1 });
    expect(regressed).toHaveLength(2);
    expect(regressed[1]).toMatchObject({ criterion: 'task.suite_floor', status: 'fail' });
    const held = await applySuiteFloor(suitesVerdict(baseSuites), { rsiDir: dir, sessionId: 's', prevGeneration: 1 });
    expect(held[1]).toMatchObject({ criterion: 'task.suite_floor', status: 'pass', score: 1 });
  });

  it('buildEvidenceBody / evidenceDigest / evidenceArtifact 口径不变', () => {
    const verdicts = [V({ criterion: 'a', score: 1 })];
    const body = buildEvidenceBody({ sessionId: 's1', generation: 3, judgeRunId: 7, verdicts, capturedAt: '2027-01-02T00:00:00.000Z' });
    expect(JSON.parse(body)).toEqual({ sessionId: 's1', generation: 3, judgeRunId: 7, capturedAt: '2027-01-02T00:00:00.000Z', verdicts });
    expect(body).toBe(JSON.stringify({ sessionId: 's1', generation: 3, judgeRunId: 7, capturedAt: '2027-01-02T00:00:00.000Z', verdicts }, null, 2));
    const digest = evidenceDigest(body);
    expect(digest).toEqual({ sha256: createHash('sha256').update(body, 'utf8').digest('hex'), bytes: Buffer.byteLength(body, 'utf8') });
    const evPath = path.join(SERVER, 'data', 'rsi', 's1-gen3-evidence.json');
    expect(evidenceArtifact(evPath, digest)).toEqual({
      path: path.relative(process.cwd(), evPath), sha256: digest.sha256, bytes: digest.bytes,
    });
  });

  it('groupRecentVerdicts：分组 / limit 截断 / score=null 不写键（两套映射各自原样）', () => {
    const rows = [
      { run_id: 9, layer: 'L1', criterion: 'a', status: 'pass', score: null, detail: null },
      { run_id: 9, layer: 'L1', criterion: 'b', status: 'fail', score: 0, detail: 'd' },
      { run_id: 8, layer: 'L1', criterion: 'a', status: 'pass', score: 1, detail: null },
      { run_id: 7, layer: 'L1', criterion: 'a', status: 'unexec', score: null, detail: null },
    ];
    const g = groupRecentVerdicts(rows, 2);
    expect(g).toHaveLength(2);
    expect(g[0].map((v) => v.criterion)).toEqual(['a', 'b']);
    expect(g[1].map((v) => v.criterion)).toEqual(['a']);
    expect('score' in g[0][0]).toBe(false);
    expect(g[0][1].score).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(toStoredVerdict(rows[0]), 'score')).toBe(true);
    expect(toRecentVerdict(rows[2])).toEqual({ layer: 'L1', criterion: 'a', status: 'pass', detail: undefined, score: 1 });
  });

  it('静态接线：service 同名 re-export 保留、新模块各 ≤300 行、service ≤500 行', () => {
    const dir = path.join(SERVER, 'src', 'services', 'rsi');
    const svc = readFileSync(path.join(dir, 'rsi-bridge.service.ts'), 'utf8');
    expect(svc).toContain("export { averageVerdicts, extractMetrics } from './rsi-bridge-parse.js';");
    expect(svc).toContain("export type { RsiVerdictState, RsiBridgeResult, RsiBridgeDeps } from './rsi-bridge.types.js';");
    expect(svc).not.toContain('export function averageVerdicts(');
    expect(svc).not.toContain('export function extractMetrics(');
    expect(svc.split('\n').length).toBeLessThanOrEqual(500);
    for (const f of ['rsi-bridge.types.ts', 'rsi-bridge-parse.ts', 'rsi-bridge-anchor.ts', 'rsi-bridge-evidence.ts', 'rsi-bridge-rows.ts']) {
      expect(readFileSync(path.join(dir, f), 'utf8').split('\n').length, f).toBeLessThanOrEqual(300);
    }
  });
});
