/**
 * 零依赖 cron 解析与求值（5 段：分 时 日 月 周）。
 *
 * 支持语法：`*`、`n`、`a-b`、`a-b/n`、`*` 加步长（如 每 5 分钟）、逗号列表。
 * 字段范围：min 0-59 / hour 0-23 / dom 1-31 / mon 1-12 / dow 0-6（0=周日）。
 * 语义：dom 与 dow 同时被限定（非 `*`）时按「或」处理（任一命中即可），cron 通行语义。
 */

export interface CronSchedule {
  minutes: number[];
  hours: number[];
  daysOfMonth: number[];
  months: number[];
  daysOfWeek: number[];
}

/** 字段是否被限定（非 `*`）——用于 dom/dow 的「或」语义判定。 */
interface FieldMeta {
  restricted: boolean;
}

function parseField(field: string, min: number, max: number): { values: number[]; restricted: boolean } {
  if (field === '*') {
    return { values: Array.from({ length: max - min + 1 }, (_, i) => min + i), restricted: false };
  }
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const trimmed = part.trim();
    if (trimmed === '') throw new Error(`invalid cron: empty field in "${field}"`);
    const [rangePart = '', stepPart] = trimmed.split('/');
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) throw new Error(`invalid cron: bad step "${stepPart}" in "${field}"`);
      step = Number(stepPart);
      if (step < 1) throw new Error(`invalid cron: step must be >= 1 in "${field}"`);
    }
    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = min;
      hi = max;
    } else if (/^\d+$/.test(rangePart)) {
      lo = Number(rangePart);
      hi = stepPart !== undefined ? max : lo; // 单值 + step：从该值起每 step 个
    } else {
      const m = /^(\d+)-(\d+)$/.exec(rangePart);
      if (!m) throw new Error(`invalid cron: bad range "${rangePart}" in "${field}"`);
      lo = Number(m[1]);
      hi = Number(m[2]);
    }
    if (lo < min || hi > max || lo > hi) {
      throw new Error(`invalid cron: value out of range [${min},${max}] in "${field}"`);
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return { values: [...values].sort((a, b) => a - b), restricted: true };
}

/** 解析 5 段 cron 表达式；非法抛 Error("invalid cron: ...")。 */
export function parseCron(expr: string): CronSchedule {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(`invalid cron: expected 5 fields, got ${parts.length}: "${expr}"`);
  }
  const [minF = '', hourF = '', domF = '', monF = '', dowF = ''] = parts;
  const minutes = parseField(minF, 0, 59);
  const hours = parseField(hourF, 0, 23);
  const dom = parseField(domF, 1, 31);
  const months = parseField(monF, 1, 12);
  const dow = parseField(dowF, 0, 6);
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: dom.values,
    months: months.values,
    daysOfWeek: dow.values,
  };
}

/** 内部：带限定标记的解析结果（dom/dow「或」语义需要 restricted 信息）。 */
interface CronScheduleInternal extends CronSchedule {
  domRestricted: boolean;
  dowRestricted: boolean;
}

function parseCronInternal(expr: string): CronScheduleInternal {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(`invalid cron: expected 5 fields, got ${parts.length}: "${expr}"`);
  }
  const [minF = '', hourF = '', domF = '', monF = '', dowF = ''] = parts;
  const minutes = parseField(minF, 0, 59);
  const hours = parseField(hourF, 0, 23);
  const dom = parseField(domF, 1, 31);
  const months = parseField(monF, 1, 12);
  const dow = parseField(dowF, 0, 6);
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: dom.values,
    months: months.values,
    daysOfWeek: dow.values,
    domRestricted: dom.restricted,
    dowRestricted: dow.restricted,
  };
}

function dayMatches(s: CronScheduleInternal, d: Date): boolean {
  const domHit = s.daysOfMonth.includes(d.getDate());
  const dowHit = s.daysOfWeek.includes(d.getDay());
  if (s.domRestricted && s.dowRestricted) {
    return domHit || dowHit; // 同时限定：或
  }
  return domHit && dowHit; // 任一为 *：与
}

/** 返回严格大于 from 的下一个触发时刻（本地时区，分钟精度）。 */
export function nextCronTime(schedule: CronSchedule, from: Date): Date {
  const s = (schedule as CronScheduleInternal).domRestricted === undefined
    ? { ...schedule, domRestricted: false, dowRestricted: false }
    : schedule as CronScheduleInternal;
  // 从 from 的下一分钟开始搜索
  const cursor = new Date(from.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  const MAX_ITER = 366 * 24 * 60; // 最多搜一年，防死循环
  for (let i = 0; i < MAX_ITER; i++) {
    if (!s.months.includes(cursor.getMonth() + 1)) {
      // 跳到下个月 1 日 00:00
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(s, cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    if (!s.hours.includes(cursor.getHours())) {
      const nextHour = s.hours.find((h) => h > cursor.getHours());
      if (nextHour !== undefined) {
        cursor.setHours(nextHour, 0, 0, 0);
      } else {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(0, 0, 0, 0);
      }
      continue;
    }
    if (!s.minutes.includes(cursor.getMinutes())) {
      const nextMin = s.minutes.find((m) => m > cursor.getMinutes());
      if (nextMin !== undefined) {
        cursor.setMinutes(nextMin, 0, 0);
      } else {
        cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      }
      continue;
    }
    return new Date(cursor.getTime());
  }
  throw new Error('invalid cron: no matching time within one year');
}

/** 便捷入口：解析表达式并求下一个触发时刻。 */
export function nextCronTimeFromExpr(expr: string, from: Date): Date {
  return nextCronTime(parseCronInternal(expr), from);
}