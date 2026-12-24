/**
 * 判据 · token 粗估口径护栏（R45-C2）。
 *
 * 背景：全库 token 计量口径是 `estimateTextTokens`（CJK 1 token/字、ASCII ≈ len/4）。
 * 但历史上有多处用 `Math.ceil(x.length / 4)` 粗估 —— DEBATE-C5 修了
 * `skillResourceDescriptors`，R45-C1 修了 `budgetToSpend`。两次都是同因：
 * 口径不一致 → 中文被低估 ~4×，闸门（注入预算 / 预算预扣）对中文失效。
 *
 * 本文件把「不得再用 len/4 粗估 token」钉成常设判据（缺闸即补闸）：
 *   1. `server/src` 非测试源码不得再出现 `x.length / 4` 式 token 粗估（允许清单为空）；
 *   2. 预算参数换算（budgetToSpend）必须走全库 CJK 口径 `estimateTextTokens`；
 *   3. 合成夹具自证：护栏对已知坏样本必红（防假绿），注释里的旧口径不算违规。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-caliber-guard.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** server/src 下全部非测试 .ts（递归）。 */
function sourceFiles(dir: string = SRC_DIR): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(p));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts')) {
      out.push(p);
    }
  }
  return out;
}

/** 去掉行注释 / 块注释行，只留代码部分（注释里提旧口径不算违规）。 */
function codeOnly(line: string): string {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return '';
  const idx = line.indexOf('//');
  return idx >= 0 ? line.slice(0, idx) : line;
}

/** 配对花括号 / 引号无关的简单扫描：找 `xxx.length / 4` 形式的 token 粗估。 */
function findRoughTokenEstimates(source: string): Array<{ line: number; text: string }> {
  const hits: Array<{ line: number; text: string }> = [];
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const code = codeOnly(lines[i] ?? '');
    if (/\.length\s*\/\s*4\b/.test(code)) hits.push({ line: i + 1, text: code.trim() });
  }
  return hits;
}

describe('R45-C2 · token 粗估口径护栏（len/4 退役）', () => {
  it('server/src 非测试源码不得再出现 x.length / 4 式 token 粗估（允许清单为空）', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      for (const hit of findRoughTokenEstimates(readFileSync(file, 'utf8'))) {
        offenders.push(`${relative(SRC_DIR, file)}:${hit.line} → ${hit.text}`);
      }
    }
    expect(offenders, `以下位置仍在用 len/4 粗估 token（应改用 estimateTextTokens）：\n${offenders.join('\n')}`).toEqual([]);
  });

  it('budgetToSpend 走全库 CJK 口径 estimateTextTokens（不回落 len/4）', () => {
    const src = readFileSync(join(SRC_DIR, 'services', 'governance', 'budget-authority.ts'), 'utf8');
    expect(src).toContain("from '../agent/token-estimator.js'");
    expect(src).toMatch(/estimateTextTokens\(payload\)/);
    expect(findRoughTokenEstimates(src)).toEqual([]);
  });

  it('合成夹具自证：护栏必抓坏样本（防假绿），注释里的旧口径不算违规', () => {
    const bad = 'const tokens = Math.min(4096, Math.ceil(payload.length / 4));';
    const hits = findRoughTokenEstimates(bad);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.text).toContain('payload.length / 4');
    // 注释行不算：旧口径说明写在注释里是合法的
    expect(findRoughTokenEstimates('// 旧口径 payload.length / 4 低估中文')).toEqual([]);
    expect(findRoughTokenEstimates(' * 旧口径 x.length / 4')).toEqual([]);
    // 行尾注释里的旧口径也不算（只看代码部分）
    expect(findRoughTokenEstimates('const ok = estimateTextTokens(p); // 旧：p.length / 4')).toEqual([]);
  });
});
