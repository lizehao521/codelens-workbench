/**
 * R40-C1（承接 R39-Q1）· 写范围锁必须自己归一化，不能依赖调用方。
 *
 * 诊断（轮 39 · 双循环互审｜外循环审质量空转 + 内循环审逻辑裸奔）：
 *   `writeScopeFor` 只做字符串前缀比较，不做词法归一 —— 两个方向都错：
 *     './src/x.ts'            → allowed:false（假阴性：合法路径被拒）
 *     'src/../../etc/passwd'  → allowed:true （假阳性：越界路径被放行）
 *   既有判据 `tests/self-upgrade/write-scope.test.ts`（7 例）只覆盖「已归一的相对路径 +
 *   反斜杠 + 相似名前缀」，`./` 与 `..` 形态 0 用例 → 判据面假绿。
 *   今天唯一生产调用方 `fs-write.tool.ts` 传 path-jail 的 sandboxRelative（path.relative
 *   结果，天然不含 `..` / `./`）→ 不可利用；但这是「闸门靠调用方自觉」的形状。
 *
 * 判据：
 *   1) `./` 前缀被折叠（假阴性修复）；
 *   2) `..` 上跳段 fail-closed 拒绝（假阳性修复）；
 *   3) 归一后仍在范围内（src/./utils/../utils/a.ts）→ 放行；
 *   4) 归一后落到范围外（src/../etc/x）→ 拒绝；
 *   5) 前缀同样归一（'./src/' 与 'src' 等价）；
 *   6) 反斜杠 + 相似名前缀边界不回退（既有判据镜像）；
 *   7) leading `..` 一律拒绝（不得因前缀相似被放行）；
 *   8) 未声明前缀时行为不变（自由对话放行）。
 */
import { describe, expect, it } from 'vitest';
import { writeScopeFor } from '../src/services/agent/write-guard.js';

describe('写范围锁 · 词法自归一（R40-C1 / 承接 R39-Q1）', () => {
  it("'./' 前缀折叠：'./src/x.ts' 落在 ['src'] 内（修复假阴性）", () => {
    expect(writeScopeFor('./src/x.ts', ['src']).allowed).toBe(true);
  });

  it("'..' 上跳段 fail-closed：'src/../../etc/passwd' 必须拒绝（修复假阳性）", () => {
    const r = writeScopeFor('src/../../etc/passwd', ['src']);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain('src/../../etc/passwd');
  });

  it('归一后仍在范围内：src/./utils/../utils/a.ts → 放行', () => {
    expect(writeScopeFor('src/./utils/../utils/a.ts', ['src/utils']).allowed).toBe(true);
  });

  it('归一后落到范围外：src/../etc/x → 拒绝', () => {
    expect(writeScopeFor('src/../etc/x', ['src']).allowed).toBe(false);
  });

  it('前缀同样归一：前缀 ./src/ 与 src 等价', () => {
    expect(writeScopeFor('src/x.ts', ['./src/']).allowed).toBe(true);
  });

  it('反斜杠 + 相似名前缀边界不回退', () => {
    expect(writeScopeFor('src\\x.ts', ['src/']).allowed).toBe(true);
    expect(writeScopeFor('src/utilss/a.ts', ['src/utils']).allowed).toBe(false);
  });

  it('leading .. 一律拒绝（../src/x.ts 不得因前缀相似被放行）', () => {
    expect(writeScopeFor('../src/x.ts', ['src']).allowed).toBe(false);
    expect(writeScopeFor('src/..', ['src']).allowed).toBe(false);
    expect(writeScopeFor('..', ['src']).allowed).toBe(false);
  });

  it('未声明前缀时行为不变（自由对话放行）', () => {
    expect(writeScopeFor('src/../../etc/passwd', null).allowed).toBe(true);
    expect(writeScopeFor('./src/x.ts', []).allowed).toBe(true);
  });
});
