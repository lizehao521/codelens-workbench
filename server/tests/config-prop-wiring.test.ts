/**
 * R25-C4 · 「AppConfig 字段必须被消费」判据（防写-only 配置回潮）
 *
 * 背景：轮 24 发现 CHECKPOINT_MAX_RUNS / CHECKPOINT_RETENTION_MB 解析后全仓 0 消费；
 * 轮 25 又发现 MCP_HEARTBEAT_INTERVAL_MS（心跳）与 8 个 fullstack-adapt / post-sync-verify 影子字段同样写-only。
 * 这类「文档 + env 都有、运行时没人读」的配置空转只能靠判据钉住。
 *
 * R28-C7（E-03）判据补强：
 *   旧口径 = 字段名在 config 目录以外的文本里「出现过」—— 注释或字符串里提一句就算被消费，
 *   写-only 字段可以在注释里被「说活」（假绿）。现改为：
 *     - 用 TypeScript AST 取**标识符**（注释 / 字符串字面量天然不算）；
 *     - 排除测试文件（测试里提到字段名不算生产消费）；
 *     - 自证夹具：注释 / 字符串提到不算、真实标识符才算（证明能红）。
 *
 * 判据：AppConfig（本体 + extends 的切片接口）的每个字段名，必须在 config 目录以外的
 *       非测试 server/src 文件里以标识符出现至少一次。写-only 字段 → 红。
 * 已知边界：只覆盖 AppConfig 面；裸 `process.env.*` 读取面不在此判据内。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const srcRoot = path.join(serverRoot, 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** 取 `{ ... }` 平衡块内容（从 openIdx 那个 `{` 开始）。 */
function braceBlock(src: string, openIdx: number): string {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(openIdx + 1, i);
    }
  }
  throw new Error('未找到配平的接口块');
}

/** 从接口块里抠字段名（`名称?: 类型;`）。 */
function propsOf(block: string): string[] {
  return [...new Set([...block.matchAll(/^\s+([A-Za-z_][\w]*)\??\s*:/gm)].map((m) => m[1]!))];
}

const CONFIG_FILES = new Set(
  [
    'config/env.ts',
    'config/env-agent-slice.ts',
    'config/env-model-source-slice.ts',
    'services/fullstack-adapt/config.ts',
    'services/post-sync-verify/config.ts',
  ].map((r) => path.join(srcRoot, ...r.split('/'))),
);

/** 测试文件（*.test.ts / *.spec.ts / tests 目录）不算「生产消费」。 */
const isTestFile = (p: string): boolean => /\.(test|spec)\.ts$/.test(p) || p.includes(`${path.sep}tests${path.sep}`);

const allFiles = walk(srcRoot);
const configTexts = [...CONFIG_FILES].map((f) => readFileSync(f, 'utf8'));
const outsideFiles = allFiles.filter((f) => !CONFIG_FILES.has(f) && !isTestFile(f));

/** 用 TS 语法树收标识符：注释 / 字符串 / 正则里的文本不算「引用」。 */
function collectIdentifiers(file: string, src: string): Set<string> {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const ids = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) ids.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return ids;
}

const consumedIdentifiers = new Set<string>();
for (const file of outsideFiles) {
  for (const id of collectIdentifiers(file, readFileSync(file, 'utf8'))) consumedIdentifiers.add(id);
}

/** AppConfig 本体 + extends 切片接口的字段全集。 */
function collectAppConfigProps(): string[] {
  const envSrc = configTexts[0]!;
  const head = envSrc.indexOf('export interface AppConfig');
  if (head < 0) throw new Error('env.ts 未找到 AppConfig 接口');
  const open = envSrc.indexOf('{', head);
  const declLine = envSrc.slice(head, open);
  const props = propsOf(braceBlock(envSrc, open));
  const extendsMatch = /extends\s+([^{]+)/.exec(declLine);
  const parents = (extendsMatch?.[1] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const parent of parents) {
    const re = new RegExp(`export interface\\s+${parent}\\b[^{]*\\{`);
    const joined = configTexts.find((t) => re.test(t));
    if (!joined) throw new Error(`extends 的切片接口 ${parent} 在 config 目录里找不到`);
    const pOpen = joined.search(re);
    const brace = joined.indexOf('{', pOpen);
    props.push(...propsOf(braceBlock(joined, brace)));
  }
  return [...new Set(props)];
}

describe('R25-C4 / R28-C7 · AppConfig 字段必须被消费（写-only 配置 = 空转）', () => {
  // R82-C4 闸：必须排在 collectAppConfigProps() 之前 —— 后者在切片漏登记时会
  // 直接抛错（suite 级红），排在前面的用例根本不会执行，闸门就看不见原因。
  // 这条用例把"白名单漏登记"从「suite 抛错」变成「一条指名道姓的判据红」。
  it('R82-C4 闸：extends 的每个切片接口都必须能在 CONFIG_FILES 里找到（新增切片不得漏登记）', () => {
    const envSrc = configTexts[0]!;
    const head = envSrc.indexOf('export interface AppConfig');
    const open = envSrc.indexOf('{', head);
    const extendsMatch = /extends\s+([^{]+)/.exec(envSrc.slice(head, open));
    const parents = (extendsMatch?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    expect(parents.length).toBeGreaterThan(0);
    for (const parent of parents) {
      const re = new RegExp(`export interface\\s+${parent}\\b[^{]*\\{`);
      expect(
        configTexts.some((t) => re.test(t)),
        `extends 的切片接口 ${parent} 不在 CONFIG_FILES 白名单里（新增切片必须同时登记，否则闸门看不见它）`,
      ).toBe(true);
    }
  });

  const props = collectAppConfigProps();

  it('判据自证：AppConfig（含 extends 切片）至少抠到 50 个字段（防正则失效假绿）', () => {
    expect(props.length).toBeGreaterThanOrEqual(50);
    expect(props).toContain('port');
  });

  it('口径自证：注释 / 字符串里提到字段名不算消费（防写-only 被注释说活）', () => {
    const commentAndString = collectIdentifiers(
      'probe.ts',
      "// port 只出现在注释\nconst label = 'port';\nconst tpl = `port`;\n",
    );
    expect(commentAndString.has('port')).toBe(false);
    const realUse = collectIdentifiers('probe.ts', 'export const p = config.port;\n');
    expect(realUse.has('port')).toBe(true);
  });

  it('每个 AppConfig 字段都在 config 目录以外的非测试源码里以标识符被引用（无写-only 字段）', () => {
    const dead = props.filter((p) => !consumedIdentifiers.has(p));
    expect(dead, `AppConfig 写-only 字段（解析了没人用）: ${dead.join(', ')}`).toEqual([]);
  });
});
