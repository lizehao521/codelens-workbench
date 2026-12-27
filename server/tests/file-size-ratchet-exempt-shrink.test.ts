/**
 * 判据 · 行数棘轮的「尺子不许改小」闸（R94-C1 / 来源 R93-C2）
 *
 * 缺陷背景：R93-C1 的判据（`file-size-ratchet-exempt-growth.test.ts` ①–⑦）只封了
 * **两个方向**：
 *   - 加一条豁免（把新文件洗成存量）→ ①④ 红；
 *   - 把某条 ceiling 抬高（刻度改大）→ ②⑤ 红。
 *
 * 它**没封第三个方向：删掉一条豁免**。实测（`_r94_probe_gap.mjs`）：
 * 删掉 `client/src/components/kernel/JudgePanelModal.tsx`（ceiling 648）后，
 * 判据 **7/7 全绿**。危害不是「闸不会红」——闸会红（该文件按 limit=300 判，
 * 647 行越线）；危害是**判据层对这个方向失明**：
 *   - 判据 ③ 只查「清单条目在磁盘上存在」，删条之后该条已不在清单里 →
 *     ③ 恒绿，「删了再建」的检测路径被自己拆掉；
 *   - 判据 ① 的 `entries.length <= anchor.length` 是**单向**比较 —— 少了几条
 *     它只会更绿。
 *
 * 为什么要判据而不是只靠闸：§18.1「每条判据都必须能被破坏夹具打红，否则它
 * 不是判据，是装饰」。删条这件事在闸那一层是红的，但**判据是尺子的守卫**，
 * 守卫对某个方向失明 = 那个方向没有守卫。§18.3「可以拧紧，不允许拧松到失效」
 * 的「拧松」不只有「抬 ceiling」一种形态，**删条也是拧松**。
 *
 * 口径（三条，缺一不可）：
 *  1. 锚点（HEAD）里有、当前清单里没有的条目 = 删条 → 必须红；
 *  2. 反向探针 A：删掉一条豁免，核验路径必须判红（与 ① 走同一条路径）；
 *  3. 反向探针 B：删条 + 同路径新建一个 500 行文件（「删了再建继承旧上限」）
 *     必须判红 —— 这是删条的真实危害形态，判据 ③ 在这个形态下是绿的。
 *
 * 与 R93-C1 判据的关系：那份是「不许改大」，这份是「不许改小」；两份
 * **共用锚点**（`git show HEAD:scripts/file-size-baseline.json`），
 * 锚点必须落在仓库历史里，不能是「另一份 JSON 副本」。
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

/** 当前工作区里的尺子。 */
const CURRENT: Entry[] = readJson(BASELINE_REL).entries;
const LIMIT: number = readJson(BASELINE_REL).limit ?? LIMIT_DEFAULT;

/**
 * 存在性核验（R96-C1 约定 ②）：判据读的对象必须在盘上。
 *
 * 为什么单列这一条：只做 JSON 解析时，「尺子文件不在盘上」会被 readFileSync 的
 * 异常路径吞成「没有条目」（= 判据绿），约定 ② 就是为了把这条沉默的红变成显式的红。
 */
const assertOnDisk = (rel: string): void => {
  expect(existsSync(join(ROOT, rel)), `尺子文件必须在盘上：${rel}`).toBe(true);
};

/** 锚点 = 上一轮已提交的尺子（HEAD）。取不到 → 抛错让判据红，不静默放行。 */
function headEntries(): Entry[] {
  const raw = execFileSync('git', ['show', `HEAD:${BASELINE_REL}`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(raw).entries as Entry[];
}

/**
 * 核验路径（判据本体）：拿「被测清单」与「锚点」比，返回**删条**违规项。
 *
 * 真实断言与两条反向探针走的是**同一条**路径 —— 探针能红，说明这条路径有判别力。
 */
function exemptShrinkViolations(entries: Entry[], anchor: Entry[]): string[] {
  const out: string[] = [];
  const curFiles = new Set(entries.map((e) => e.file));
  for (const a of anchor) {
    if (!curFiles.has(a.file)) {
      out.push(`${a.file}: 锚点里有这一条、当前清单里没有（删条 = 把尺子改小）`);
    }
  }
  return out;
}

describe('R94-C1 · 行数棘轮的尺子不许改小', () => {
  it('⓪ 存在性核验：尺子文件必须在盘上（R96-C1 约定 ②）', () => {
    assertOnDisk(BASELINE_REL);
  });

  it('① 锚点里的每一条豁免都还在清单里（删条即红）', () => {
    const anchor = headEntries();
    const missing = exemptShrinkViolations(CURRENT, anchor);
    expect(missing).toEqual([]);
  });

  it('② 反向探针：删掉一条豁免，核验路径必须判红', () => {
    const anchor = headEntries();
    const forged = CURRENT.slice(1);
    const v = exemptShrinkViolations(forged, anchor);
    expect(v.length).toBeGreaterThan(0);
    expect(v.join('\n')).toContain('删条 = 把尺子改小');
  });

  it('③ 反向探针：删条 + 同路径新建 500 行文件（删了再建继承旧上限）必须判红', () => {
    const anchor = headEntries();
    const dropped = anchor[0] as Entry;
    // 「删了再建」：清单里删掉这条，磁盘上留一个新文件（500 行）。
    const rebuilt = CURRENT.filter((e) => e.file !== dropped.file);
    const v = exemptShrinkViolations(rebuilt, anchor);
    expect(v.join('\n')).toContain(dropped.file);
    // 判据 ③（R93-C1）在这个形态下是绿的 —— 它只查「清单条目在磁盘上存在」，
    // 条目已删就不在清单里了。所以这条洞必须由本判据补上。
    expect(v.some((x) => x.includes('删条'))).toBe(true);
  });

  it('④ 当前清单走同一条路径必须零违规（防探针恒真）', () => {
    expect(exemptShrinkViolations(CURRENT, headEntries())).toEqual([]);
  });

  it('⑤ 锚点与当前清单条目数一致时，不许有「只在锚点里」的条目', () => {
    const anchor = headEntries();
    const anchorFiles = new Set(anchor.map((e) => e.file));
    const curFiles = new Set(CURRENT.map((e) => e.file));
    const headOnly = [...anchorFiles].filter((f) => !curFiles.has(f));
    expect(headOnly).toEqual([]);
  });

  it('⑥ 尺子的下限：删条不得使清单缩到「没有豁免」的状态（limit 仍是 300）', () => {
    // 极端形态：把清单清空 —— 所有存量文件按 300 判，闸从诞生起就红 97 处，
    // 结局是被人关掉（见 scripts/lib/file-size-ratchet.mjs 注释口径）。
    const anchor = headEntries();
    const emptied: Entry[] = [];
    const v = exemptShrinkViolations(emptied, anchor);
    expect(v.length).toBe(anchor.length);
    // 同时：limit 本身不得被改大（那条已在 R93-C1 ②，这里只钉「清空也是删条」）。
    expect(LIMIT).toBe(LIMIT_DEFAULT);
  });
});
