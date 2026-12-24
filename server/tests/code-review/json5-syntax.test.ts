/**
 * R23-C3 判据 · `.json5` 语法检查不再假阻塞。
 *
 * 诊断（方向一空转）：`syntax.checker.ts` 对 `.json5` 直接走 `JSON.parse`，
 *   JSON5 合法文件（注释 / 尾逗号 / 单引号）被判「语法错误 · 阻塞」→ 假红；
 *   而 `.json5` 在 `SUPPORTED_EXT` 与扫描器支持清单里（宣称支持）。
 *
 * 判据：
 *   1) 带注释 + 尾逗号 + 单引号的合法 JSON5 → 空数组；
 *   2) 纯 JSON 的 .json5 → 空数组；
 *   3) `.json` 仍严格：尾逗号判阻塞（既有契约不放松）；
 *   4) `.json5` 结构错误（括号未闭合）仍判阻塞（不能因为容忍就放行）。
 */
import { describe, expect, it } from 'vitest';
import { checkSyntax } from '../../src/services/code-review/dimension-checkers/syntax.checker.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { ScannedFile } from '../../src/services/code-review/file-scanner.js';

const config = loadReviewConfig({});

function file(rel: string, content: string): ScannedFile {
  const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase();
  return { relativePath: rel, absolutePath: rel, layer: 'config', extension: ext, size: content.length, content };
}

describe('R23-C3 · .json5 语法检查不再假阻塞', () => {
  it('带注释 / 尾逗号 / 单引号的合法 JSON5 返回空数组', async () => {
    const src = "{\n  // 说明\n  key: 'value',\n  list: [1, 2,],\n}\n";
    expect(await checkSyntax(file('ok.json5', src), config)).toEqual([]);
  });

  it('纯 JSON 写法的 .json5 也通过', async () => {
    expect(await checkSyntax(file('ok.json5', '{ "a": 1 }\n'), config)).toEqual([]);
  });

  it('.json 仍严格：尾逗号判阻塞', async () => {
    const issues = await checkSyntax(file('bad.json', '{ "key": "value", }\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('阻塞');
  });

  it('.json5 结构错误（括号未闭合）仍判阻塞', async () => {
    const issues = await checkSyntax(file('bad.json5', '{\n  a: 1,\n  b: [1, 2\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('阻塞');
  });
});
