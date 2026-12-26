/** json.format — pretty/compact/sort-keys/validate plus JSON Pointer extraction. */

import type { ToolDefinition } from '../../types/tool.js';

/** Minimal RFC 6901 JSON Pointer: "" = whole doc, "/a/b/0" = path segments. */
function resolvePointer(doc: unknown, pointer: string): { found: boolean; value?: unknown } {
  if (pointer === '') return { found: true, value: doc };
  if (!pointer.startsWith('/')) return { found: false };
  let current: unknown = doc;
  for (const rawSegment of pointer.slice(1).split('/')) {
    const segment = rawSegment.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(current)) {
      // RFC 6901：数组下标必须是 "0" 或非零开头十进制整数；拒绝空串/前导零/小数/指数。
      if (!/^(?:0|[1-9][0-9]*)$/.test(segment)) return { found: false };
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return { found: false };
      current = current[index];
    } else if (current !== null && typeof current === 'object') {
      // RFC 6901 只应命中自有属性；`in` 会遍历原型链，导致 /toString、/__proto__
      // 等命中 Object.prototype 上的继承属性（安全缺口）。改用 hasOwn 门控。
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return { found: false };
      current = (current as Record<string, unknown>)[segment];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === 'object') {
    // null 原型：JSON.parse 能产出 **own** 的 `__proto__` 键，而 `{}` 接收后
    // `sorted[key] = …` 会命中原型 setter —— 该键被吞掉（sort-keys 静默丢数据），
    // 结果对象的原型还会被换成用户数据。`utils/digest.ts` 的 canonicalizeArgs
    // 已用同一手法修过同类缺陷，两处必须一致：一处修了、一处没修，缺口就还在。
    const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(value as Record<string, unknown>).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/** 输出摘要文案（从 handler 抽离 2 个判定点：圈复杂度 16 → 14）。 */
function modeSummary(mode: string): string {
  if (mode === 'compact') return '已压缩为单行 JSON';
  if (mode === 'sort-keys') return '已按键排序美化';
  return '已美化';
}

const MAX_INPUT_CHARS = 1_000_000;

export const jsonFormatTool: ToolDefinition = {
  name: 'json.format',
  wireName: 'json_format',
  displayName: 'JSON 处理',
  category: 'compute',
  description:
    '处理 JSON：mode=pretty（缩进美化）/compact（压缩）/sort-keys（键排序美化）/validate（仅校验）。可选 path 用 JSON Pointer（如 "/data/0/name"）提取子片段。',
  inputSchema: {
    type: 'object',
    properties: {
      input: { type: 'string', description: 'JSON 文本', maxLength: 1000000 },
      mode: { type: 'string', enum: ['pretty', 'compact', 'sort-keys', 'validate'], description: '处理模式，缺省 pretty' },
      path: { type: 'string', description: 'JSON Pointer，缺省整个文档', maxLength: 512 },
    },
    required: ['input'],
    additionalProperties: false,
  },
  timeoutMs: 5000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args) => {
    const input = String(args.input ?? '');
    if (input.length > MAX_INPUT_CHARS) {
      return {
        ok: false,
        summary: `输入超过 ${MAX_INPUT_CHARS} 字符上限`,
        error: { code: 'PAYLOAD_TOO_LARGE', kind: 'invalid_args', message: `输入超过 ${MAX_INPUT_CHARS} 字符上限` },
      };
    }
    const mode = args.mode === undefined ? 'pretty' : String(args.mode);
    if (!['pretty', 'compact', 'sort-keys', 'validate'].includes(mode)) {
      return {
        ok: false,
        summary: 'mode 必须是 pretty/compact/sort-keys/validate',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'mode 必须是 pretty/compact/sort-keys/validate' },
      };
    }
    let doc: unknown;
    try {
      doc = JSON.parse(input);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        summary: 'JSON 解析失败',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: `JSON 解析失败：${message}` },
      };
    }

    if (args.path !== undefined) {
      const pointer = resolvePointer(doc, String(args.path));
      if (!pointer.found) {
        return {
          ok: false,
          summary: `JSON Pointer "${String(args.path)}" 未命中`,
          error: {
            code: 'TOOL_INVALID_ARGS',
            kind: 'invalid_args',
            message: `JSON Pointer "${String(args.path)}" 未命中文档`,
          },
        };
      }
      doc = pointer.value;
    }

    if (mode === 'validate') {
      return { ok: true, summary: 'JSON 合法', data: { valid: true } };
    }
    const rendered =
      mode === 'compact' ? JSON.stringify(doc) : JSON.stringify(mode === 'sort-keys' ? sortKeysDeep(doc) : doc, null, 2);
    return {
      ok: true,
      summary: modeSummary(mode),
      data: { output: rendered ?? 'null', mode, bytes: Buffer.byteLength(rendered ?? '') },
    };
  },
};
/*
 * ── 测试运行备注（T1 回归面）────────────────────────────────────────────
 * 测试目的：`sort-keys` 必须保真 —— 排序只改键序，不得改键集/值/原型。
 *   重点两条：① 含 own `__proto__` 键的文档排序后该键仍在且值不变；
 *   ② 排序结果的对象原型仍是 Object.prototype（或 null），不被用户数据替换。
 * 运行方式（仓库根，不需要起服务；两种等价）：
 *   1) 全套件：cd server && npm run test:acceptance
 *   2) 单文件：cd server && npx vitest run tests/self-upgrade/json-pointer-array-index.test.ts
 *   3) 临时探针：cd server && node --experimental-strip-types --input-type=module -e "
 *        const {jsonFormatTool}=await import('./src/tools/builtin/json-format.tool.ts');
 *        console.log(await jsonFormatTool.handler({input:'{\"__proto__\":{\"x\":1},\"a\":2}',mode:'sort-keys'}));"
 * 预期结果：
 *   - 输出 `{"__proto__":{"x":1},"a":2}` 的排序形态（`__proto__` 在 `a` 之前）；
 *   - `( {} ).x === undefined`（未污染全局原型）；
 *   - `ok:true`、`bytes` 等于输出字节数；若键被吞，用例必须红，不能退化成「少一个键但 ok」。
 * 覆盖现状：现有 `tests/self-upgrade/json-pointer-array-index.test.ts` 只测 Pointer，
 *   未覆盖 sort-keys 的键集保真 —— 本条备注即该缺口的登记点（补测需人，`tests/` 属 D4）。
 */