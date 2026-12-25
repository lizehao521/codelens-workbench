/**
 * R4-A 判据（判据先行，v2.82.1）—— tool.forge 的写盘必须服从 writeScope。
 *
 * 诊断（`阶段-R4.md` §2）：`fs_write` 有写范围锁，但同一条 run 里 `tool.forge` 的
 *   ① 定义文件（`tmp/tools/<session>/<name>.json`）
 *   ② 晋升测试文件（`tests/tools/<name>.test.ts`）
 *   ③ 版本文件（`.codelens/tool-library/<session>/<name>.version.json`）
 *   ④ 能力库 CHANGELOG（`.codelens/tool-library/<session>/CHANGELOG.md`）
 *   ⑤ 能力库定义副本（`.codelens/tool-library/<session>/<name>.json`）
 * 五处写点**都不经 writeScopeFor** → 声明了写范围仍能写到范围外。
 *
 * 本文件先红后绿：实现前 5 条越界用例全红（写盘成功 = 缺陷），实现后必须全部被拒。
 * 语义边界（写入本判据以免被误读）：eval.propose 的写点在**沙箱外**（`../data/eval-proposals`），
 * 不由 writeScope（沙箱内相对前缀）管辖，故另用一条判据钉死它「只写沙箱外、绝不写沙箱内」。
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toolForgeTool } from '../src/tools/builtin/tool-forge.tool.js';
import { runPromotion } from '../src/tools/builtin/tool-forge-shared.js';
import { evalProposeTool } from '../src/tools/builtin/eval-propose.tool.js';
import { defPath, libraryDir, scopeDir } from '../src/tools/builtin/tool-forge-shared.js';

const SESSION = 's-r4a';

const ctx = (sandboxRoot: string, writeScope?: { allow: string[] }) =>
  ({
    sandboxRoot,
    sessionId: SESSION,
    toolCallId: 't1',
    callId: 'c1',
    iteration: 1,
    signal: new AbortController().signal,
    reportProgress: () => {},
    ...(writeScope ? { writeScope } : {}),
  }) as never;

const spec = {
  name: 'demo_tool',
  description: '演示用工具',
  why_not_existing: '既有工具无法一把梭完成这件组合动作',
  steps: [{ tool: 'fs_read', args: { path: 'a.txt' } }],
  references: [{ title: 'ref', url: 'https://example.com' }],
} as never;

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'r4a-'));

describe('R4-A · tool.forge 写盘受 writeScope 约束', () => {
  it('create：声明范围不含 tmp/tools → 拒写且不落盘', async () => {
    const root = tmp();
    try {
      const out = (await toolForgeTool.handler({ operation: 'create', ...(spec as Record<string, unknown>) }, ctx(root, { allow: ['server/src'] }))) as never as {
        ok: boolean;
        error?: { code: string };
        summary: string;
      };
      expect(out.ok, JSON.stringify(out)).toBe(false);
      expect(out.error?.code).toBe('WRITE_GATE_CLOSED');
      expect(out.summary).toContain('写范围');
      expect(existsSync(defPath(ctx(root) as never, 'demo_tool'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('create：声明范围含 tmp/tools → 放行（不误伤正常 run）', async () => {
    const root = tmp();
    try {
      const out = (await toolForgeTool.handler({ operation: 'create', ...(spec as Record<string, unknown>) }, ctx(root, { allow: ['tmp/tools'] }))) as never as {
        ok: boolean;
        error?: { code: string };
      };
      expect(out.ok, JSON.stringify(out)).toBe(true);
      expect(existsSync(defPath(ctx(root) as never, 'demo_tool'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('promote：声明范围不含 tests/tools 与能力库 → 拒写，且测试文件/库文件都不落盘', async () => {
    const root = tmp();
    try {
      const r = await runPromotion(ctx(root, { allow: ['server/src'] }) as never, 'demo_tool', spec);
      expect(r.ok, JSON.stringify(r)).toBe(false);
      expect((r as { outcome?: { error?: { code?: string } } }).outcome?.error?.code).toBe('WRITE_GATE_CLOSED');
      expect(existsSync(path.join(root, 'tests', 'tools', 'demo_tool.test.ts'))).toBe(false);
      expect(existsSync(path.join(libraryDir(ctx(root) as never), 'demo_tool.json'))).toBe(false);
      expect(existsSync(path.join(libraryDir(ctx(root) as never), 'CHANGELOG.md'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('promote：声明范围覆盖三处写点 → 放行并真落盘', async () => {
    const root = tmp();
    try {
      const allow = ['tests/tools', '.codelens/tool-library'];
      const r = await runPromotion(ctx(root, { allow }) as never, 'demo_tool', spec);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      expect(existsSync(path.join(libraryDir(ctx(root) as never), 'demo_tool.json'))).toBe(true);
      expect(existsSync(path.join(libraryDir(ctx(root) as never), 'demo_tool.version.json'))).toBe(true);
      expect(existsSync(path.join(libraryDir(ctx(root) as never), 'CHANGELOG.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('无 writeScope（自由对话）→ 行为不变（不回归）', async () => {
    const root = tmp();
    try {
      const out = (await toolForgeTool.handler({ operation: 'create', ...(spec as Record<string, unknown>) }, ctx(root))) as never as { ok: boolean };
      expect(out.ok).toBe(true);
      expect(existsSync(scopeDir(ctx(root) as never))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('R4-A · eval.propose 的写点边界（沙箱外，不受 writeScope 管辖但必须钉住）', () => {
  // 2026-12-25 裁决（R8 · 用户拍板）：**不套 writeScopeFor** —— 这一段是给下一轮的人看的，别再"顺手补上"。
  // 理由：eval.propose 的写点恒在沙箱外（`sandboxRoot/../data/eval-proposals`），而写范围是「沙箱内相对前缀」语义；
  // 套进去只会让**所有声明了写范围的 run 一律失去提案功能**（`path.relative` 出来是 `../…` → fail-closed），
  // 属于伪修复：安全面没有变好，能力面直接没了。真正的边界因此由本判据钉死：无论是否声明范围，只写沙箱外、绝不写沙箱内。
  // 失效条件：若提案目录哪天搬进沙箱（产品语义变更），本注释与裁决一起失效，须重判并改为套 writeScopeFor。
  it('无论是否声明写范围，都只写沙箱外 data/eval-proposals，绝不写沙箱内', async () => {
    const root = tmp();
    const dataParent = path.resolve(root, '..');
    try {
      const res = (await evalProposeTool.handler({
        id: 'demo_proposal',
        title: '演示提案',
        buggy: 'module.exports = 1;\n',
        exportName: 'x',
        publicCases: [{ input: [1], expected: 2 }],
        hiddenCases: [{ input: [2], expected: 3 }],
        sourceUrls: ['https://example.com/a'],
      } as never, ctx(root, { allow: ['server/src'] }))) as never as { ok: boolean; data?: { accepted?: boolean } };
      // 工具本身可能因校验不通过而 ok:true/accepted:false，但落盘位置必须恒定：沙箱外。
      expect(res.ok).toBe(true);
      const staged = path.join(dataParent, 'data', 'eval-proposals');
      expect(existsSync(staged), '提案必须落在沙箱外的 data/eval-proposals').toBe(true);
      // 沙箱内不得出现任何提案/套件文件
      expect(existsSync(path.join(root, 'data'))).toBe(false);
      expect(existsSync(path.join(root, 'eval-proposals'))).toBe(false);
    } finally {
      rmSync(path.join(dataParent, 'data'), { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
});
