// 客户端 cron 预校验（5 段：分 时 日 月 周）—— 与服务端 server/src/services/rsi/cron.ts 的口径对齐。
//
// 为什么在前端也要校验：提交前就提示比「点了保存等服务端 400」快一个来回，而且
// 用户改一个字就能看到反馈。**服务端仍然是唯一权威**（同一份规则在那边再判一次），
// 这里只是把可判定的语法/范围问题提前暴露，不做任何「大概能用」的放行。

interface FieldSpec {
  min: number;
  max: number;
  label: string;
}

const FIELD_SPECS: FieldSpec[] = [
  { min: 0, max: 59, label: '分钟' },
  { min: 0, max: 23, label: '小时' },
  { min: 1, max: 31, label: '日' },
  { min: 1, max: 12, label: '月' },
  { min: 0, max: 6, label: '周' },
];

function fieldError(field: string, spec: FieldSpec): string | null {
  if (field === '*') return null;
  for (const part of field.split(',')) {
    const trimmed = part.trim();
    if (trimmed === '') return `${spec.label}字段有空项`;
    const [rangePart = '', stepPart, ...rest] = trimmed.split('/');
    if (rest.length > 0) return `${spec.label}字段步长写法非法：${trimmed}`;
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) return `${spec.label}字段步长必须是正整数：${trimmed}`;
      step = Number(stepPart);
      if (step < 1) return `${spec.label}字段步长必须 ≥ 1：${trimmed}`;
    }
    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = spec.min;
      hi = spec.max;
    } else if (/^\d+$/.test(rangePart)) {
      lo = Number(rangePart);
      hi = stepPart !== undefined ? spec.max : lo;
    } else {
      const m = /^(\d+)-(\d+)$/.exec(rangePart);
      if (!m) return `${spec.label}字段范围写法非法：${trimmed}`;
      lo = Number(m[1]);
      hi = Number(m[2]);
    }
    if (lo < spec.min || hi > spec.max || lo > hi) {
      return `${spec.label}字段超出范围 ${spec.min}-${spec.max}：${trimmed}`;
    }
  }
  return null;
}

/**
 * 校验 cron 表达式。
 * @returns 错误提示文本；null = 语法上可用（仍需服务端确认排程可算出下一次时刻）。
 */
export function cronError(expr: string): string | null {
  const raw = expr.trim();
  if (!raw) return 'cron 不能为空（5 段：分 时 日 月 周）';
  const parts = raw.split(/\s+/);
  if (parts.length !== 5) {
    return `cron 需要 5 段（分 时 日 月 周），当前 ${parts.length} 段`;
  }
  for (let i = 0; i < 5; i += 1) {
    const err = fieldError(parts[i]!, FIELD_SPECS[i]!);
    if (err) return err;
  }
  return null;
}

/** 常用预设：新建表单里给一键填入，避免用户背 cron 语法。 */
export const CRON_PRESETS: Array<{ label: string; cron: string }> = [
  { label: '每分钟', cron: '* * * * *' },
  { label: '每小时', cron: '0 * * * *' },
  { label: '每天 09:00', cron: '0 9 * * *' },
  { label: '每周一 09:00', cron: '0 9 * * 1' },
];
