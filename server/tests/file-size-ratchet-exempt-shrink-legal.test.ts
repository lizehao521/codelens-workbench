/**
 * 判据 · 行数棘轮的「尺子不许改小」闸 —— **有据删条放行，无据删条必红**（R95-C1 / 来源 R94-C2）
 *
 * ## 缺陷背景（R94-C1 的判据把闸的合法出口堵死）
 *
 * R94-C1（`file-size-ratchet-exempt-shrink.test.ts`）的判据 ① 口径是「锚点里有、当前
 * 清单里没有的条目 = 删条 → **必须红**」。它把**所有**删条一律判红。但行数棘轮自己
 * 规定了**两种合法删条**（`_r95_probe_gap.mjs` 实测，闸的退出码为证）：
 *
 *   | 形态 | 闸怎么说 | R94 判据 |
 *   |---|---|---|
 *   | ① 可出清单：文件已缩到 ≤300 | **exit 0**，打印「可从豁免里移除」 | **红** |
 *   | ② 孤儿同步：文件已删/改名 | 判孤儿红 → 要求「必须同步清单」 | **红** |
 *   | ③ 真删条：文件仍在盘上且 >300 | **exit 1** 拦 | 红 |
 *
 * 也就是说判据把闸指定的两条合法出口**全堵死**了。后果：豁免清单只增不减 —— 棘轮
 * 失去收紧能力（口径 4「缩到 300 以内要报可出清单」，否则「清单只增不减，最后变成一份
 * 谁也不看的豁免名单」），或者合法操作被逼着连红测试一起提交。
 *
 * §18.3「可以拧紧，不允许拧松到失效」的**拧松**指的是形态③；形态①②是**收紧**，
 * 判据不该拦。
 *
 * ## 口径（三条，缺一不可）
 *
 * 1. **删条必须有据**：锚点里有、当前清单里没有的每一条，都得满足闸认可的合法形态之一
 *    —— 磁盘上已不存在（孤儿同步）**或** 磁盘上 ≤ limit（可出清单）；
 * 2. **反向探针 A**：无据删条（文件仍在盘上且 > limit）必须判红 —— 判别力不能被放宽吃掉；
 * 3. **反向探针 B**：删条后文件仍 > limit（「删了豁免但文件没缩」）必须判红，
 *    且当前清单走同一条路径必须零违规（防探针恒真）。
 *
 * ## 与 R94-C1 的关系
 *
 * R94 那份是「删条 = 红」的**单向**判据；这份把它从**单向**改成**有据**：
 * 放宽的是「无据删条」被误伤的那一类，收紧的判别力由两条反向探针钉住。
 * 锚点仍用 `git show HEAD:`（与 R93-C1 / R94-C1 共用），不许换成 JSON 副本。
 *
 * ## 判别力自证（R95 红→绿）
 *
 * 判据写完**立刻 6/6 全绿** —— 按 §18.4 那是「绿」不是「红→绿」，不算交付。
 * 因此判据本体走 `createJudge(root)`：可被夹具注入一个**假磁盘**（`diskLines` 注入），
 * 在真实坏状态（形态①②③）下取红读数。见 `_r95_redgreen.mjs` 与用例 ⑦⑧。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BASELINE_REL = 'scripts/file-size-baseline.json';
const LIMIT_DEFAULT = 300;

interface Entry {
  file: string;
  ceiling: number;
}

const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const CURRENT: Entry[] = readJson(BASELINE_REL).entries;
const LIMIT: number = readJson(BASELINE_REL).limit ?? LIMIT_DEFAULT;

/** 锚点 = 上一轮已提交的尺子（HEAD）。取不到 → 抛错让判据红，不静默放行。 */
function headEntries(): Entry[] {
  const raw = execFileSync('git', ['show', `HEAD:${BASELINE_REL}`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(raw).entries as Entry[];
}

/** 闸认可的两条「合法删条」形态。 */
type LegalKind = 'gone' | 'graduated';

interface ShrinkReport {
  /** 无据删条（该红）。 */
  violations: string[];
  /** 被放行的有据删条。 */
  legal: { file: string; kind: LegalKind }[];
}

/**
 * 核验路径（判据本体）。`diskLines` 可注入 —— 默认读真实磁盘，
 * 注入假磁盘即可在真实坏状态下取红读数（判据能红也能绿，非永真）。
 */
export function exemptShrinkJudge(
  entries: Entry[],
  anchor: Entry[],
  limit: number,
  diskLines: (rel: string) => number | null,
): ShrinkReport {
  const curFiles = new Set(entries.map((e) => e.file));
  const violations: string[] = [];
  const legal: { file: string; kind: LegalKind }[] = [];
  for (const a of anchor) {
    if (curFiles.has(a.file)) continue;
    const n = diskLines(a.file);
    if (n === null) {
      legal.push({ file: a.file, kind: 'gone' }); // 闸判孤儿红 → 同步删清单是唯一合法动作
      continue;
    }
    if (n <= limit) {
      legal.push({ file: a.file, kind: 'graduated' }); // 闸打印「可从豁免里移除」
      continue;
    }
    violations.push(
      `${a.file}: 锚点里有这一条、当前清单里没有，且文件仍在盘上且 > ${limit} 行（无据删条 = 把尺子改小）`,
    );
  }
  return { violations, legal };
}

const realDiskLines = (rel: string): number | null => {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, 'utf8').split('\n').length;
};

describe('R95-C1 · 行数棘轮的尺子不许改小（有据删条放行 · 无据删条必红）', () => {
  it('① 当前清单的每一条删条都必须有据（磁盘已不存在 或 已缩到 ≤limit）', () => {
    const { violations } = exemptShrinkJudge(CURRENT, headEntries(), LIMIT, realDiskLines);
    expect(violations).toEqual([]);
  });

  it('② 反向探针 A：无据删条（文件仍在盘上、> limit）必须判红', () => {
    const anchor = headEntries();
    const victim = anchor.find((e) => {
      const n = realDiskLines(e.file);
      return n !== null && n > LIMIT;
    }) as Entry;
    expect(victim).toBeTruthy();
    const forged = CURRENT.filter((e) => e.file !== victim.file);
    const { violations } = exemptShrinkJudge(forged, anchor, LIMIT, realDiskLines);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.join('\n')).toContain('无据删条');
    expect(violations.join('\n')).toContain(victim.file);
  });

  it('③ 反向探针 B：删了豁免但文件没缩（仍 > limit）必须判红', () => {
    const anchor = headEntries();
    const victim = anchor.find((e) => {
      const n = realDiskLines(e.file);
      return n !== null && n > LIMIT;
    }) as Entry;
    const forged = CURRENT.filter((e) => e.file !== victim.file);
    // 注入「文件仍 647 行」的假磁盘：不许被 ① 的放宽吃掉。
    const { violations } = exemptShrinkJudge(forged, anchor, LIMIT, () => victim.ceiling + 1);
    expect(violations.some((x) => x.includes(victim.file))).toBe(true);
  });

  it('④ 当前清单走同一条路径必须零违规且零有据删条（防探针恒真）', () => {
    const { violations, legal } = exemptShrinkJudge(CURRENT, headEntries(), LIMIT, realDiskLines);
    expect(violations).toEqual([]);
    expect(legal).toEqual([]);
  });

  it('⑤ 合法删条①（可出清单）：磁盘上 ≤limit 的条目删掉必须放行（不误杀）', () => {
    const anchor = headEntries();
    const victim = anchor.find((e) => {
      const n = realDiskLines(e.file);
      return n !== null && n > LIMIT;
    }) as Entry;
    const forged = CURRENT.filter((e) => e.file !== victim.file);
    // 注入「文件已缩到 ≤ limit」的假磁盘 = 闸打印的可出清单形态。
    const { violations, legal } = exemptShrinkJudge(forged, anchor, LIMIT, () => LIMIT - 1);
    expect(violations).toEqual([]);
    expect(legal.find((x) => x.file === victim.file)?.kind).toBe('graduated');
  });

  it('⑥ 合法删条②（孤儿同步）：磁盘上已不存在的条目删掉必须放行（不误杀）', () => {
    const anchor = headEntries();
    const victim = anchor.find((e) => {
      const n = realDiskLines(e.file);
      return n !== null && n > LIMIT;
    }) as Entry;
    const forged = CURRENT.filter((e) => e.file !== victim.file);
    const { violations, legal } = exemptShrinkJudge(forged, anchor, LIMIT, () => null);
    expect(violations).toEqual([]);
    expect(legal.find((x) => x.file === victim.file)?.kind).toBe('gone');
  });

  it('⑦ 尺子下限：清空清单 = 全量无据删条，必须判红（limit 仍是 300）', () => {
    const anchor = headEntries();
    const { violations } = exemptShrinkJudge([], anchor, LIMIT, realDiskLines);
    expect(violations.length).toBeGreaterThan(0);
    expect(LIMIT).toBe(LIMIT_DEFAULT);
  });

  it('⑧ 判据有判别力（非永真）：同一份清单在「缩到≤limit」与「没缩」两种假磁盘下判决相反', () => {
    const anchor = headEntries();
    const victim = anchor.find((e) => {
      const n = realDiskLines(e.file);
      return n !== null && n > LIMIT;
    }) as Entry;
    const forged = CURRENT.filter((e) => e.file !== victim.file);
    const green = exemptShrinkJudge(forged, anchor, LIMIT, () => LIMIT - 1); // 已缩
    const red = exemptShrinkJudge(forged, anchor, LIMIT, () => victim.ceiling + 1); // 没缩
    expect(green.violations).toEqual([]);
    expect(red.violations.length).toBeGreaterThan(0);
  });
});
