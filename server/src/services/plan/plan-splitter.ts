/**
 * 交付物拆分器 — 纯函数：按行把 message 拆成可执行单元。
 * 不碰 I/O，不 import 任何外部模块。
 */

export interface SplitUnit {
  id: string;
  text: string;
}

/** 行首编号/项目符号前缀：`-` `*` `1.` `1、` `(1)` 等。 */
const PREFIX_RE = /^\s*(?:[-*•·]|\d+[.、)]|\(\d+\)|（\d+）)\s*/;

/** 只含标点/空白/常见分隔符的行视为空行。 */
const PUNCT_ONLY_RE = /^[\s\p{P}\p{S}]+$/u;

export function splitDeliverables(message: string): SplitUnit[] {
  const lines = message.split(/\r?\n/);
  const units: SplitUnit[] = [];
  for (const raw of lines) {
    const stripped = raw.replace(PREFIX_RE, '').trim();
    if (stripped.length < 2) continue;
    if (PUNCT_ONLY_RE.test(stripped)) continue;
    units.push({ id: `unit-${units.length}`, text: stripped });
  }
  return units.length <= 1 ? [] : units;
}