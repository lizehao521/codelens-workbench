/**
 * 判据（R130-C1）：破坏夹具 `_r128_mutation_probe.mjs` 的 M3 find 串必须与
 * `_r122_dogfood.mjs` 的 ROOT 行同构，否则 M3 报 FIXTURE-ERROR，夹具 3/3 退化。
 *
 * 缺陷：轮 129 把 dogfood 的 ROOT 从裸相对 `'server'` 改成脚本位置锚定后，
 * 夹具 M3 的 find 串没跟着改 → M3 不再产生变异（未命中），破坏验证假性降级。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REVIEW = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'review');

const read = (name: string) => readFileSync(join(REVIEW, name), 'utf8');

const findStringsFor = (probeSrc: string, file: string): string[] => {
  const out: string[] = [];
  const re = new RegExp(`'${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}',\\s*\n?\\s*("(?:[^"\\\\]|\\\\.)*")`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(probeSrc)) !== null) out.push(JSON.parse(m[1]) as string);
  return out;
};

describe('R130-C1 破坏夹具 find 串与源脚本现状同构', () => {
  it('M3 的 find 串在 _r122_dogfood.mjs 里命中', () => {
    const probe = read('_r128_mutation_probe.mjs');
    const dogfood = read('_r122_dogfood.mjs');
    const finds = findStringsFor(probe, '_r122_dogfood.mjs');
    expect(finds.length).toBeGreaterThan(0);
    for (const f of finds) expect(dogfood.includes(f)).toBe(true);
  });

  it('M1/M2 的 find 串也各自命中源脚本', () => {
    const probe = read('_r128_mutation_probe.mjs');
    for (const [file, src] of [
      ['_r127_scan.mjs', read('_r127_scan.mjs')],
      ['_r127_sum.mjs', read('_r127_sum.mjs')],
    ] as const) {
      const finds = findStringsFor(probe, file);
      expect(finds.length).toBeGreaterThan(0);
      for (const f of finds) expect(src.includes(f)).toBe(true);
    }
  });
});
