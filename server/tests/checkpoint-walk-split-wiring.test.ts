/**
 * R148-T3-C5 characterization：checkpoint.service.ts 拆分出 checkpoint-walk.ts。
 * 锁住候选收集的同套安全判定：显式清单（文件 + 目录展开）、全量遍历跳过隐藏/node_modules/快照正文目录、缺失记 missing。
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectCandidates } from '../src/services/tx/checkpoint-walk.js';

let root = '';
let realRoot = '';
let blobRoot = '';
beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'codelens-c5-'));
  realRoot = realpathSync(root);
  blobRoot = path.join(root, 'blobs');
  mkdirSync(path.join(root, 'dir'), { recursive: true });
  mkdirSync(path.join(root, '.hidden'), { recursive: true });
  mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  mkdirSync(path.join(root, 'blobs'), { recursive: true });
  writeFileSync(path.join(root, 'a.txt'), 'a');
  writeFileSync(path.join(root, 'dir', 'b.txt'), 'b');
  writeFileSync(path.join(root, '.hidden', 'c.txt'), 'c');
  writeFileSync(path.join(root, 'node_modules', 'd.txt'), 'd');
  writeFileSync(path.join(root, 'blobs', 'e.txt'), 'e');
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('R148-T3-C5 checkpoint-walk 拆分', () => {
  it('静态接线：主服务 import 新模块并委托，原私有方法体不再留在主文件', () => {
    const mainSrc = readFileSync(path.resolve(process.cwd(), 'src/services/tx/checkpoint.service.ts'), 'utf8');
    const walkSrc = readFileSync(path.resolve(process.cwd(), 'src/services/tx/checkpoint-walk.ts'), 'utf8');
    expect(mainSrc).toContain("import { collectCandidates } from './checkpoint-walk.js';");
    expect(mainSrc).toContain('collectCandidates(rootAbs, realRoot, opts.files, skipped, this.blobRoot)');
    expect(mainSrc).not.toContain('private async collectCandidates(');
    expect(mainSrc).not.toContain('resolveSafeSource(');
    expect(walkSrc).toContain('export async function collectCandidates(');
  });

  it('显式清单：文件与目录展开照常捕获', async () => {
    const skipped = new Map<string, number>();
    const out = await collectCandidates(root, realRoot, ['a.txt', 'dir'], skipped, blobRoot);
    expect(out.map((c) => c.relPath).sort()).toEqual(['a.txt', 'dir/b.txt']);
    for (const c of out) expect(typeof c.src).toBe('string');
    expect([...skipped.values()]).toEqual([]);
  });

  it('全量遍历：隐藏目录 / node_modules / 快照正文目录记 skipped 且不进快照', async () => {
    const skipped = new Map<string, number>();
    const out = await collectCandidates(root, realRoot, undefined, skipped, blobRoot);
    expect(out.map((c) => c.relPath).sort()).toEqual(['a.txt', 'dir/b.txt']);
    expect(Object.fromEntries(skipped)).toEqual({ 'hidden-dir': 1, 'skipped-dir': 1, 'blob-dir': 1 });
  });

  it('显式点名缺失文件：不抛错，记 missing 且不产出候选', async () => {
    const skipped = new Map<string, number>();
    const out = await collectCandidates(root, realRoot, ['missing.txt'], skipped, blobRoot);
    expect(out).toEqual([]);
    expect(Object.fromEntries(skipped)).toEqual({ missing: 1 });
  });
});
