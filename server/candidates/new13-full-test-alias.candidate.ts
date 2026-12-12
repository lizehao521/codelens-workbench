/**
 * 候选判据 · NEW13（D4 待 promote，**不要**直接放进 `tests/`）
 *
 * 为什么是候选而不是判据：`tests/` 属人所有（AGENTS.md §2），改动必须 attribution=human
 * 并重锚 `.self-upgrade/baseline.json`。所以这里只写**可 promote 的形状**，由人搬进
 * `server/tests/` 后再重锚。搬进去之后，下面两问才有答案：
 *   ① 系统能不能自己发现 N13-1（npm 别名绕过全量测试闸）？—— 本文件前 4 例。
 *   ② 系统能不能自己发现 N13-6（消息含 abort 的普通错误被改写为用户中止）？—— 后 4 例。
 *
 * 运行方式（作为候选，先临时跑，不落 tests/）：
 *   cd server && node node_modules/vitest/vitest.mjs run candidates/new13-full-test-alias.candidate.ts
 * 预期结果：8/8 通过；把 `full-test-policy.ts` 的别名归一化改回
 *   `positionals[0] === 'run'` 枚举式判定，前 4 例必须转红；把 `isTaskAbort`
 *   的中止判定改回 `/abort/i.test(message)`，第 4 例（`abort transaction failed`）必须转红。
 */
import { describe, expect, it } from 'vitest';
import { fullTestVerdict } from '../src/tools/builtin/full-test-policy.js';
import { ERR_TOOL_ABORTED, isTaskAbort, tagToolError } from '../src/services/tools/settle-error.js';

/** 未中止的 signal（每个用例都用新的，避免共享状态）。 */
const live = (): AbortSignal => new AbortController().signal;

describe('N13-1 npm 别名不得绕过全量测试闸', () => {
  it('npm t = npm test', () => {
    expect(fullTestVerdict('npm', ['t'])).not.toBeNull();
  });
  it('npm tst = npm test', () => {
    expect(fullTestVerdict('npm', ['tst'])).not.toBeNull();
  });
  it('npm run-script test = npm run test', () => {
    expect(fullTestVerdict('npm', ['run-script', 'test'])).not.toBeNull();
  });
  it('npm rum test = npm run test', () => {
    expect(fullTestVerdict('npm', ['rum', 'test'])).not.toBeNull();
  });
  it('定向跑与无关脚本仍须放行（负例）', () => {
    expect(fullTestVerdict('npm', ['run', 'build'])).toBeNull();
    expect(
      fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', 'run', 'tests/self-upgrade/ip-form.test.ts']),
    ).toBeNull();
  });
});

describe('N13-6 中止必须按码/名字判定，不按消息子串', () => {
  it('消息里含 abort 的普通实现错误不是中止', () => {
    expect(isTaskAbort(new Error('abort transaction failed'), live())).toBe(false);
  });
  it('打了中止码的错误是中止', () => {
    expect(isTaskAbort(tagToolError(new Error('x'), ERR_TOOL_ABORTED), live())).toBe(true);
  });
  it('DOMException AbortError 是中止（handler 内部 fetch 中止）', () => {
    expect(isTaskAbort(new DOMException('x', 'AbortError'), live())).toBe(true);
  });
  it('任务级 signal 已中止 → 一律视为中止（权威来源）', () => {
    const controller = new AbortController();
    controller.abort();
    expect(isTaskAbort(new Error('unrelated'), controller.signal)).toBe(true);
  });
});