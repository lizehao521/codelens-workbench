/**
 * 判据 · 行数棘轮的「尺子不许改大」闸（R93-C1 / 来源 R91-C2）
 *
 * 缺陷背景：`scripts/check-file-size.mjs` 只保证「行数不增长」。它的尺子 =
 * `scripts/file-size-baseline.json` 的 `entries`（97 条存量豁免，实测全部 > 300 行，
 * 其中 67 条上限 == 实测行数、slack = 0）。尺子是纯文本，可以随手改大：
 *   - 给 `entries` 加一条 → 把一个 500 行的新文件「洗」成存量；
 *   - 把某条的 `ceiling` 从 400 改成 900 → 把刻度改大；
 *   - 删掉一条再在同路径新建 → 继承旧上限（这条已有闸：evaluate 判孤儿）。
 * 闸脚本自己读的就是这份清单，**它无法自证清单没被改过**——所以这道闸落在
 * 判据层：拿 `HEAD` 里已提交的那份清单当锚点，改尺子即红。
 *
 * 口径（五条，缺一不可）：
 *  1. 条目数只许减：本轮清单条数 ≤ HEAD 锚点条数；
 *  2. 上限只许下调：没有任何条目的 ceiling 高于锚点（新增条目 = 无限大 → 红）；
 *  3. 不许「删了再建」继承旧上限：清单每条都必须在磁盘上真实存在；
 *  4. 反向探针 A：加一条豁免，同一条核验路径必须红；
 *  5. 反向探针 B：把 ceiling 调大，同一条核验路径必须红。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BASELINE_REL = 'scripts/file-size-baseline.json';

interface Entry {
  file: string;
  ceiling: number;
}

const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

/** 当前工作区里的尺子。 */
const CURRENT: Entry[] = readJson(BASELINE_REL).entries;

/**
 * 锚点 = 上一轮已提交的尺子（HEAD）。
 *
 * 用 git 对象库而不是「另一份 JSON 副本」：副本自己也会被改大，锚点必须落在
 * 仓库历史里。取不到（无 git / 无 HEAD）→ 抛错，让判据红而不是静默放行。
 */
function headEntries(): Entry[] {
  const raw = execFileSync('git', ['show', `HEAD:${BASELINE_REL}`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(raw).entries as Entry[];
}

/**
 * 核验路径（判据本体）：拿「被测清单」与「锚点」比，返回违规项。
 * 真实断言与两条反向探针走的是**同一条**路径——探针能红，说明这条路径有判别力。
 */
function exemptGrowthViolations(entries: Entry[], anchor: Entry[]): string[] {
  const out: string[] = [];
  const anchorCeiling = new Map(anchor.map((e) => [e.file, e.ceiling]));

  if (entries.length > anchor.length) {
    out.push(`豁免条目数 ${entries.length} > 锚点 ${anchor.length}（尺子只许缩）`);
  }

  for (const e of entries) {
    const prev = anchorCeiling.get(e.file);
    if (prev === undefined) {
      out.push(`${e.file}: 锚点里没有这一条（新加的豁免 = 把新文件洗成存量）`);
      continue;
    }
    if (e.ceiling > prev) {
      out.push(`${e.file}: ceiling ${prev} → ${e.ceiling}（刻度被改大）`);
    }
    if (!existsSync(join(ROOT, e.file))) {
      out.push(`${e.file}: 清单里有它、磁盘上没有（删了再建会继承旧上限）`);
    }
  }
  return out;
}

describe('R93-C1 · 行数棘轮的尺子不许改大', () => {
  it('① 豁免条目数只许减不许增（对比 HEAD 锚点）', () => {
    const anchor = headEntries();
    expect(CURRENT.length).toBeLessThanOrEqual(anchor.length);
  });

  it('② 没有任何条目的 ceiling 高于 HEAD 锚点', () => {
    const anchor = headEntries();
    const anchorCeiling = new Map(anchor.map((e) => [e.file, e.ceiling]));
    const raised: string[] = [];
    for (const e of CURRENT) {
      const prev = anchorCeiling.get(e.file);
      if (prev === undefined) raised.push(`${e.file}: 新增条目`);
      else if (e.ceiling > prev) raised.push(`${e.file}: ${prev} → ${e.ceiling}`);
    }
    expect(raised).toEqual([]);
  });

  it('③ 清单每条都在磁盘上真实存在（防「删了再建」继承旧上限）', () => {
    const missing = CURRENT.filter((e) => !existsSync(join(ROOT, e.file))).map((e) => e.file);
    expect(missing).toEqual([]);
  });

  it('④ 反向探针：给 entries 加一条豁免，核验路径必须判红', () => {
    const anchor = headEntries();
    const forged: Entry[] = [
      ...CURRENT,
      { file: 'server/src/__brand_new_500_lines__.ts', ceiling: 500 },
    ];
    const v = exemptGrowthViolations(forged, anchor);
    expect(v.length).toBeGreaterThan(0);
    expect(v.join('\n')).toContain('锚点里没有这一条');
  });

  it('⑤ 反向探针：把某条 ceiling 调大，核验路径必须判红', () => {
    const anchor = headEntries();
    const target = CURRENT[0] as Entry;
    const forged: Entry[] = CURRENT.map((e) =>
      e.file === target.file ? { ...e, ceiling: e.ceiling + 100 } : e,
    );
    const v = exemptGrowthViolations(forged, anchor);
    expect(v.join('\n')).toContain('刻度被改大');
  });

  it('⑥ 反向探针：当前清单本身走同一条路径必须零违规（防探针恒真）', () => {
    expect(exemptGrowthViolations(CURRENT, headEntries())).toEqual([]);
  });

  it('⑦ 尺子改动必须有出口：闸脚本 + 判据两条路都能拦住「加一条豁免」', () => {
    // 「缺闸即补闸」的硬要求：上面 ①–⑥ 全是**判据层**，但判据层只在 vitest 里跑。
    // 谁想改大尺子，改完顺手跳过测试照样能提交。所以必须有**机器可查的出口**：
    // 改这份清单的正当途径只有 `node scripts/check-file-size.mjs --tighten`
    //（只下调、且写入 attribution=human + 重锚提示）。判据要能证明这条出口存在。
    const gateSrc = readFileSync(join(ROOT, 'scripts/check-file-size.mjs'), 'utf8');
    expect(gateSrc).toContain('--tighten');
    expect(gateSrc).toContain('tighten(baseline.entries, files)');
    // 只下调不得上调：出口本身必须调 tighten（min），不得有上调分支。
    const tightenSrc = readFileSync(join(ROOT, 'scripts/lib/file-size-ratchet.mjs'), 'utf8');
    expect(tightenSrc).toContain('Math.min(e.ceiling, now)');
    expect(tightenSrc.includes('Math.max')).toBe(false);
  });
});
