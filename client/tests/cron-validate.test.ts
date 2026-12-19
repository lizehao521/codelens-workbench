// 客户端 cron 预校验（cronError）—— 与服务端 cron.ts 口径对齐的纯函数判据。
//
// 判据：合法表达式返回 null；段数不对 / 越界 / 步长非法 / 空串都给出可读原因。
// 反向校验：把范围判定去掉，`0 99 * * *` 会返回 null → 必红。

import { describe, expect, it } from 'vitest';
import { CRON_PRESETS, cronError } from '../src/lib/cron-validate';

describe('cronError', () => {
  it('合法表达式 → null（含列表、范围、步长）', () => {
    for (const expr of ['* * * * *', '0 9 * * *', '*/5 * * * *', '0 9 * * 1', '0 0 1,15 * *', '10-20/2 * * * *', '0 9-17 * * 1-5']) {
      expect(cronError(expr)).toBeNull();
    }
  });

  it('段数不对 → 提示 5 段', () => {
    expect(cronError('')).toMatch(/不能为空/);
    expect(cronError('* * * *')).toMatch(/5 段/);
    expect(cronError('* * * * * *')).toMatch(/5 段/);
  });

  it('越界 → 指出字段与范围', () => {
    expect(cronError('60 * * * *')).toMatch(/分钟.*0-59/);
    expect(cronError('0 99 * * *')).toMatch(/小时.*0-23/);
    expect(cronError('0 9 32 * *')).toMatch(/日.*1-31/);
    expect(cronError('0 9 * 13 *')).toMatch(/月.*1-12/);
    expect(cronError('0 9 * * 7')).toMatch(/周.*0-6/);
  });

  it('写法非法 → 指出写法问题', () => {
    expect(cronError('every minute')).toMatch(/5 段/);
    expect(cronError('*/0 * * * *')).toMatch(/步长/);
    expect(cronError('*/x * * * *')).toMatch(/步长/);
    expect(cronError('a-b * * * *')).toMatch(/范围/);
    expect(cronError('1,,2 * * * *')).toMatch(/空项/);
  });

  it('预设都能通过校验（预设与判据同源，不允许「点了就红」）', () => {
    expect(CRON_PRESETS.length).toBeGreaterThan(0);
    for (const preset of CRON_PRESETS) expect(cronError(preset.cron)).toBeNull();
  });
});
