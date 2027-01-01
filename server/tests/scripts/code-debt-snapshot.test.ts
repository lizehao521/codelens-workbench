/**
 * 判据 · 需求侧闭环③ 代码量棘轮与结构债收敛读数（R145-C1 · attribution=human）。
 *
 * 钉住：只读派生、不修改 file-size-baseline.json、不抬 ceiling、不重构存量；
 * 口径声明「棘轮只保证不增长，非无文件超限」；超 300 行清单按行数降序且与基线对照；同输入逐字节一致。
 */
import { describe, expect, it } from 'vitest';
import { buildCodeDebtSnapshot } from '../../../scripts/lib/code-debt-snapshot.mjs';

const input = {
  today: '2027-01-02',
  limit: 300,
  entries: [{ file: 'server/src/a.ts', ceiling: 900 }, { file: 'server/src/b.ts', ceiling: 600 }],
  overFiles: [{ path: 'server/src/a.ts', lines: 880 }, { path: 'server/src/b.ts', lines: 555 }],
  dirStats: [{ dir: 'server/src', files: 594, lines: 86170 }, { dir: 'server/tests', files: 614, lines: 82335 }],
  totalFiles: 2057,
  totalLines: 264432,
  srcLines: 86170,
  testLines: 103777,
};

describe('需求侧闭环③ · 代码量棘轮与结构债收敛读数判据先行', () => {
  it('只读派生：不修改 file-size-baseline.json，不抬 ceiling', () => {
    const r = buildCodeDebtSnapshot(input);
    expect(r.writes).toEqual([]);
    expect(r.text).toContain('不抬 ceiling');
    expect(r.text).toContain('不重构存量');
  });

  it('口径诚实：棘轮只保证不增长，非无文件超限', () => {
    expect(buildCodeDebtSnapshot(input).text).toContain('只保证行数不增长');
  });

  it('超 300 行清单按行数降序，且与存量 baseline 对照出 0 个新增越线', () => {
    const r = buildCodeDebtSnapshot(input);
    expect(r.overCount).toBe(2);
    expect(r.unlistedCount).toBe(0);
    expect(r.text.indexOf('880')).toBeLessThan(r.text.indexOf('555'));
    expect(r.text).toContain('0 个新增越线');
  });

  it('目录集中度按行数降序，total 与 demand-snapshot 对齐', () => {
    const r = buildCodeDebtSnapshot(input);
    expect(r.text).toContain('2057');
    expect(r.text).toContain('264432');
    expect(r.text.indexOf('server/src')).toBeLessThan(r.text.indexOf('server/tests'));
  });

  it('同输入复算两次逐字节一致', () => {
    expect(buildCodeDebtSnapshot(input).text).toBe(buildCodeDebtSnapshot(input).text);
  });
});
