/**
 * R4-B 判据（v2.83.0）—— 执行器级写范围前置准入（登记制）。
 *
 * 钉住四件事：
 *   ① 覆盖完整：所有 `category:'file'` 的工具都必须在 `WRITE_INTENTS` 登记（新工具漏登记 → 红）；
 *   ② 词法前置有效：声明 `server/src` 时 `fs.write` 到 `other/` 被拒、到 `server/src/` 放行；
 *   ③ 绝对路径不误伤：绝对路径由既有 jail/allowedDirs 处理，本层跳过（防"为了严而误拒"）；
 *   ④ opaque 写入的兜底：无审批闸的 opaque 写入在声明范围时拒；有审批闸的放行但必须带 `scopeUnverifiable`；
 *   ⑤ 不回归：未声明写范围时一律放行；jail 先于 scope 的顺序契约判据仍绿（另跑 order-guard）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_TOOLS } from '../src/tools/builtin/index.js';
import { WRITE_INTENTS, missingWriteIntents, preAdmitWriteIntent } from '../src/services/tools/write-intent.js';
import { codeMergeTool } from '../src/tools/builtin/code-merge.tool.js';
import { fsWriteTool } from '../src/tools/builtin/fs-write.tool.js';

const def = (wireName: string) => BUILTIN_TOOLS.find((d) => d.wireName === wireName)!;

describe('R4-B · 写意图登记完整性', () => {
  it('所有 category:file 的工具都已登记（漏登记即红）', () => {
    const fileTools = BUILTIN_TOOLS.filter((d) => d.category === 'file');
    // 反假绿：file 类工具现在至少 7 个；若分类被改空，这条必须红而不是"0 个所以通过"
    expect(fileTools.length).toBeGreaterThanOrEqual(6);
    expect(missingWriteIntents(BUILTIN_TOOLS)).toEqual([]);
    expect(Object.keys(WRITE_INTENTS).length).toBeGreaterThanOrEqual(fileTools.length);
  });

  // R4-B′（v2.85.1）修红队 B-1：只扫 category:'file' 会漏掉 compute 类里确实写盘的工具
  // （tool_forge / eval_propose）。这里静态扫描 builtin 源码里的写 API，把「谁真的会写盘」
  // 作为独立来源，防止新加一个 compute 写盘工具时无人报警。
  it('源码里出现写 API 的工具都必须登记（compute 类漏网即红）', () => {
    const builtinDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/tools/builtin');
    const writeApi = /\b(writeFile|appendFile|mkdir|copyFile|rename|rm)(Sync)?\s*\(/;
    // 扫描面须覆盖「拆模块后的兄弟实现文件」（X-ops.ts / X-shared.ts …）：
    // 只扫 *.tool.ts 时，tool_forge 把 writeFile 挪进 tool-forge-ops.ts 后本条会假绿/误红（R58 融合轮修）。
    const allTs = readdirSync(builtinDir).filter((n) => n.endsWith('.ts'));
    const wireByFile = new Map<string, string>();
    for (const f of allTs) {
      const wire = /wireName:\s*'([a-z_]+)'/.exec(readFileSync(path.join(builtinDir, f), 'utf8'))?.[1];
      if (f.endsWith('.tool.ts') && wire) wireByFile.set(f, wire);
    }
    const scanned: string[] = [];
    for (const f of allTs) {
      const src = readFileSync(path.join(builtinDir, f), 'utf8');
      if (!writeApi.test(src)) continue;
      let wire = wireByFile.get(f);
      if (!wire && !f.endsWith('.tool.ts')) {
        const owner = `${f.replace(/\.ts$/, '').replace(/-[a-z]+$/, '')}.tool.ts`;
        wire = wireByFile.get(owner);
      }
      if (wire && !scanned.includes(wire)) scanned.push(wire);
    }
    // 反假绿：扫描本身至少要命中这几个已知写盘工具，否则是正则失效而非"没人写盘"
    expect(scanned).toEqual(expect.arrayContaining(['fs_write', 'tool_forge', 'eval_propose']));
    expect(missingWriteIntents(BUILTIN_TOOLS, scanned)).toEqual([]);
    for (const wire of scanned) expect(WRITE_INTENTS[wire].kind).not.toBe('none');
  });

  it('新加的 compute 写盘工具若漏登记，必须被报出来（不是静默放过）', () => {
    expect(missingWriteIntents(BUILTIN_TOOLS, ['fs_write', 'brand_new_writer'])).toEqual(['brand_new_writer']);
  });

  it('登记表里每条都必须有 why（说明为什么这样判）', () => {
    for (const [wire, intent] of Object.entries(WRITE_INTENTS)) {
      expect(intent.why, `${wire} 缺 why`).toBeTruthy();
      expect(intent.why.length).toBeGreaterThan(4);
    }
  });
});

describe('R4-B · argsPath 类：词法前置', () => {
  const scope = { writeScope: { allow: ['server/src'] } };

  it('args.path 在声明范围内 → 放行', () => {
    expect(preAdmitWriteIntent(def('fs_write'), { path: 'server/src/a.ts' }, scope).allowed).toBe(true);
  });

  it('args.path 在范围外 → 拒（WRITE_GATE_CLOSED 由执行器给出）', () => {
    const v = preAdmitWriteIntent(def('fs_write'), { path: 'docs/x.md' }, scope);
    expect(v.allowed).toBe(false);
    expect(v.reason).toContain('写范围');
  });

  it('上跳路径（a/../b）不得借词法归一逃出范围', () => {
    expect(preAdmitWriteIntent(def('fs_write'), { path: 'server/src/../../etc/passwd' }, scope).allowed).toBe(false);
  });

  it('绝对路径 → 本层跳过（交给 jail/allowedDirs，不误伤）', () => {
    expect(preAdmitWriteIntent(def('fs_write'), { path: '/tmp/anywhere.txt' }, scope).allowed).toBe(true);
  });

  it('rename 的 newPath 越界 → 拒（写入目标不止 args.path）', () => {
    const v = preAdmitWriteIntent(def('fs_write'), { path: 'server/src/a.ts', operation: 'rename', newPath: 'docs/leak.md' }, scope);
    expect(v.allowed).toBe(false);
    expect(preAdmitWriteIntent(def('fs_write'), { path: 'server/src/a.ts', operation: 'rename', newPath: 'server/src/b.ts' }, scope).allowed).toBe(true);
  });

  it('未声明写范围 → 一律放行（向后兼容）', () => {
    expect(preAdmitWriteIntent(def('fs_write'), { path: 'docs/x.md' }, {}).allowed).toBe(true);
  });

  it('只读工具（fs_read / fs_glob / fs_list / code_search）→ 放行', () => {
    for (const wire of ['fs_read', 'fs_glob', 'fs_list', 'code_search']) {
      expect(preAdmitWriteIntent(def(wire), { path: 'docs/x.md' }, scope).allowed, wire).toBe(true);
    }
  });
});

describe('R4-B · opaque 类：审批兜底', () => {
  it('有审批闸（code_merge soft / merge_adapt hard）→ 放行且带 scopeUnverifiable 标记', () => {
    const v = preAdmitWriteIntent(def('code_merge'), { resultId: 'r1', operation: 'merge' }, { writeScope: { allow: ['server/src'] } });
    expect(v.allowed).toBe(true);
    expect(v.scopeUnverifiable).toBe(true);
    expect(def('merge_adapt').approvalMode).toBe('hard');
  });

  it('无审批闸的 opaque 写入 → 拒（fail-closed，不许"范围不可验证"静默通过）', () => {
    const noApproval = { ...codeMergeTool, approvalMode: 'none' as const };
    const v = preAdmitWriteIntent(noApproval, { resultId: 'r1', operation: 'merge' }, { writeScope: { allow: ['server/src'] } });
    expect(v.allowed).toBe(false);
    expect(v.reason).toContain('无法从入参推出');
  });

  it('internal 类（tool_forge / eval_propose）→ 放行且不带 scopeUnverifiable（自查不冒充"无法验证"）', () => {
    for (const wire of ['tool_forge', 'eval_propose']) {
      const v = preAdmitWriteIntent(def(wire), {}, { writeScope: { allow: ['server/src'] } });
      expect(v.allowed, wire).toBe(true);
      expect(v.scopeUnverifiable, wire).toBeUndefined();
      expect(WRITE_INTENTS[wire].kind).toBe('internal');
    }
  });

  it('fs_write 是 argsPath 而不是 opaque（防止有人图省事改成 opaque 绕过判定）', () => {
    expect(WRITE_INTENTS.fs_write.kind).toBe('argsPath');
    expect(fsWriteTool.wireName).toBe('fs_write');
  });
});
