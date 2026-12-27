/**
 * R97-C1 判据 —— `writeScopeFor` 形参与 R88-C1 已删死字段同名（R88-C1′）。
 *
 * 背景（轮 97 诊断 · backlog R88-C1′ 闭合）：
 *   轮 88（R88-C1）把 `gateWriteCall` 的 `relPath` / `allowedPrefixes` 两个
 *   「零传参死字段」删掉了 —— 因为写范围锁已在 4 处工具层生效，gateWriteCall
 *   里的那段是第 4 处重复实现且无 IO 判不了真路径。
 *   但同一个文件里 `writeScopeFor(relPath, allowedPrefixes, logPath)` 的**形参名**
 *   与那两个已删字段**同名**。读代码的人会以为「写范围锁的输入」就是这两个字段，
 *   于是：
 *     · 误以为写范围锁被删了 / 以为 gateWriteCall 还有范围锁；
 *     · 新写调用方时抄形参名去填 `GateWriteCallInput`（该字段已不存在 → 编译不过）；
 *     · 让「死字段已删」这条结论读起来像「范围锁已废」。
 *   这是**零行为变化**的纯命名歧义，形参名必须与已删字段区分开。
 *
 * 判据（精炼类，零行为变化）：
 *   ① `writeScopeFor` 形参不再叫 `relPath` / `allowedPrefixes`（静态锁，红→绿）；
 *   ② 形参个数与语义不变：3 个形参，第 1 个是相对路径、第 2 个是可缺省的允许前缀、
 *      第 3 个是可缺省的账本路径（防「顺手改签名」）；
 *   ③ 反向探针：`GateWriteCallInput` 仍**不含** `relPath` / `allowedPrefixes`
 *      （不得把已删字段名反向接线回来）；
 *   ④ 反向探针：`gateWriteCall` 仍不调 `writeScopeFor`（不得把范围锁加回闸门层）；
 *   ⑤ 判别力自证：用真实源码跑一遍判据函数，确认「旧形参名」会被判红（判据不是永真）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeScopeFor } from '../src/services/agent/write-guard.js';

const SRC_PATH = '../src/services/agent/write-guard.ts';

function readSrc(): string {
  return readFileSync(new URL(SRC_PATH, import.meta.url), 'utf8');
}

/** 取 writeScopeFor 的形参表（从 `export function writeScopeFor(` 到匹配的 `)`）。 */
function writeScopeParams(src: string): string | null {
  const start = src.indexOf('export function writeScopeFor(');
  if (start === -1) return null;
  const open = src.indexOf('(', start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return null;
}

/** 取 `GateWriteCallInput` 接口体（从声明到匹配的 `}`）。 */
function gateWriteCallInterfaceBody(src: string): string | null {
  const start = src.indexOf('export interface GateWriteCallInput');
  if (start === -1) return null;
  const open = src.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return null;
}

/** 取 `gateWriteCall` 函数体（从函数声明到下一个顶层声明或 EOF）。 */
function gateWriteCallBody(src: string): string | null {
  const start = src.indexOf('export function gateWriteCall(');
  if (start === -1) return null;
  const open = src.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return null;
}

/**
 * 判据的纯判定函数（供 ⑤ 判别力自证复用）。
 * @returns 违规描述数组；空数组 = 合规。
 */
function findFormalParamNameViolations(params: string): string[] {
  const out: string[] = [];
  const bad = ['relPath', 'allowedPrefixes'];
  for (const name of bad) {
    // 只按「形参声明」匹配：名字后紧跟可缺省标记 / 冒号，避免误伤注释里的词。
    const re = new RegExp(`(^|[,\\s(])${name}\\s*[?:]`, 'm');
    if (re.test(params)) out.push(`writeScopeFor 形参仍叫 ${name}（与 R88-C1 已删死字段同名）`);
  }
  return out;
}

describe('R97-C1 · writeScopeFor 形参不与 R88-C1 已删死字段同名（R88-C1′）', () => {
  it('① writeScopeFor 形参不再叫 relPath / allowedPrefixes', () => {
    const params = writeScopeParams(readSrc());
    expect(params, 'writeScopeFor 形参表必须可解析').not.toBeNull();
    expect(findFormalParamNameViolations(params as string)).toEqual([]);
    expect(params).not.toContain('relPath');
    expect(params).not.toContain('allowedPrefixes');
  });

  it('② 形参个数与语义不变（3 个：路径 / 可缺省前缀 / 可缺省账本路径）', () => {
    const params = writeScopeParams(readSrc()) as string;
    // 按顶层逗号切（避开 `readonly string[]` 之类内部逗号 —— 本签名内无括号逗号）
    const parts = params.split(',').map((s) => s.trim()).filter(Boolean);
    expect(parts.length, '必须仍是 3 个形参').toBe(3);
    expect(parts[0]).toMatch(/:\s*string/); // 第 1 个：相对路径，必填
    expect(parts[1]).toMatch(/\?\s*:/); // 第 2 个：可缺省前缀
    expect(parts[2]).toMatch(/\?\s*:/); // 第 3 个：可缺省账本路径
  });

  it('③ 反向探针：GateWriteCallInput 仍不含 relPath / allowedPrefixes（不得反向接线）', () => {
    const body = gateWriteCallInterfaceBody(readSrc());
    expect(body, 'GateWriteCallInput 接口体必须可解析').not.toBeNull();
    expect(body).not.toContain('relPath');
    expect(body).not.toContain('allowedPrefixes');
    // 接口仍在（不得把整个接口删掉）
    expect(body).toContain('occupancy');
    expect(body).toContain('planItemId');
  });

  it('④ 反向探针：gateWriteCall 仍不调 writeScopeFor（不得把范围锁加回闸门层）', () => {
    const body = gateWriteCallBody(readSrc());
    expect(body, 'gateWriteCall 函数体必须可解析').not.toBeNull();
    expect(body).not.toContain('writeScopeFor(');
  });

  it('⑤ 判别力自证：旧形参名（relPath / allowedPrefixes）会被判据打红', () => {
    // 用真实源码 + 人为塞回的旧形参名，验证判据不是永真。
    const old = 'relPath: string, allowedPrefixes?: readonly string[] | null, logPath?: string';
    expect(findFormalParamNameViolations(old).length).toBeGreaterThan(0);
    // 换成当前（合规）形参名 → 不报
    const current = writeScopeParams(readSrc()) as string;
    expect(findFormalParamNameViolations(current)).toEqual([]);
  });

  it('⑥ 零行为变化：writeScopeFor 判定语义不变（越界拒 / 范围内放 / 无前缀放行）', () => {
    const denied = writeScopeFor('docs/leak.md', ['server/src']);
    expect(denied.allowed).toBe(false);
    expect(String(denied.reason)).toContain('NOT_RUN');
    expect(writeScopeFor('server/src/a.ts', ['server/src']).allowed).toBe(true);
    expect(writeScopeFor('anything/at/all.ts', undefined).allowed).toBe(true);
    expect(writeScopeFor('../escape.ts', ['server/src']).allowed).toBe(false);
  });
});
