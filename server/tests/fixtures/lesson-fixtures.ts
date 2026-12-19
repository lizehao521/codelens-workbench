/**
 * lesson-budget 用例的定长经验夹具（从 test 文件外移，满足行数棘轮）。
 *
 * 口径：`E07-xxxx…` 定长、纯 ASCII，字符数可精确心算，避免用例里出现
 * 「长度看起来对、实际差一」的假绿。
 */
import type { LessonStat } from '../../src/services/agent/lesson-budget.js';

/** 定长经验：`E07-xxxx…`（默认 40 字符）。 */
export function lessonAt(i: number, width = 40): string {
  const tag = `E${String(i).padStart(2, '0')}-`;
  return tag + 'x'.repeat(Math.max(0, width - tag.length));
}

export function mkLessons(count: number, width = 40): string[] {
  return Array.from({ length: count }, (_, i) => lessonAt(i, width));
}

/** 无样本证据：从没被注入过，也没有任何判决结果。 */
export function noEvidence(lessons: string[]): LessonStat[] {
  return lessons.map((lesson) => ({ lesson, passes: 0, fails: 0, injected: 0 }));
}
