/**
 * R149-B1 characterization：scripts/lib/mutations.mjs 数据表拆分到 mutations-part{1,2,3}.mjs。
 * 锁住三件事：① MUTATIONS 导出内容与拆分前逐字节一致（sha256 基线）；
 * ② 入口文件只做拼接（不含条目字面量），消费方 import 路径与导出名不变；
 * ③ 每个分片 ≤300 行（check-file-size 口径：split('\n').length）且导出名约定不变。
 * attribution=human（scripts/ 与 tests/ 属人所有）。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUTATIONS } from '../../../scripts/lib/mutations.mjs';

const ROOT = path.resolve(process.cwd(), '..');
const BASELINE_SHA256 = '24edc645bbcd6f5c9b0eab78395f78cb8370339eddaed12154fc7f81a7824429';
const PARTS = [1, 2, 3];

describe('R149-B1 mutations.mjs 数据分片', () => {
  it('MUTATIONS 92 条且 JSON 指纹与拆分前一致（零行为变化）', () => {
    expect(MUTATIONS).toHaveLength(92);
    const sha = createHash('sha256').update(JSON.stringify(MUTATIONS)).digest('hex');
    expect(sha).toBe(BASELINE_SHA256);
  });

  it('入口文件只做拼接：三个分片 import + spread，自身不保留条目字面量', () => {
    const entry = readFileSync(path.join(ROOT, 'scripts', 'lib', 'mutations.mjs'), 'utf8');
    for (const n of PARTS) {
      expect(entry).toContain(`import { MUTATIONS_PART${n} } from './mutations-part${n}.mjs';`);
      expect(entry).toContain(`...MUTATIONS_PART${n},`);
    }
    expect(entry).toContain('export const MUTATIONS = [');
    expect(entry).not.toContain("id: '");
    expect(entry.split('\n').length).toBeLessThanOrEqual(300);
  });

  it('每个分片 ≤300 行且导出约定的 PART 常量', () => {
    for (const n of PARTS) {
      const src = readFileSync(path.join(ROOT, 'scripts', 'lib', `mutations-part${n}.mjs`), 'utf8');
      expect(src.split('\n').length, `part${n}`).toBeLessThanOrEqual(300);
      expect(src).toContain(`export const MUTATIONS_PART${n} = [`);
    }
  });

  it('拼接后的条目仍是原对象引用（顺序敏感）：首尾 id 锚定', () => {
    expect(MUTATIONS[0].id).toBe('path-jail-traversal');
    expect(MUTATIONS[MUTATIONS.length - 1].id).toBe('loop-back-to-workspace');
    const ids = new Set(MUTATIONS.map((m) => m.id));
    expect(ids.size).toBe(92);
  });
});
