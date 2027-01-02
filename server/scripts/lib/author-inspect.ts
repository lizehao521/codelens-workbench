/**
 * 判据静态检查 / 靶子导出面与 inputSchema 抽取 / 草案编译检查（R149-B2 自 author-task.ts 抽出；函数体零改写）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();

/** 判据文件的机械校验。 */
export function judgeLint(source: string, targetFile: string): { ok: boolean; reason?: string } {
  if (!/import\s*\{\s*describe/.test(source)) return { ok: false, reason: '缺少 vitest 导入' };
  const its = source.match(/\bit\(/g)?.length ?? 0;
  if (its < 3) return { ok: false, reason: `只有 ${its} 条断言，至少要 3 条` };
  if (/\.skip\b|\.todo\b|\.only\b/.test(source)) return { ok: false, reason: '不许有 skip/todo/only' };
  // 允许 import 目标模块与 builtin 注册表，其余业务模块一律不许（不许读实现细节来凑断言）。
  //
  // 注意路径前缀：判据草稿在 candidates/（用 '../src/...'），但最终落进
  // tests/self-upgrade/（变成 '../../src/...'）。原先只认 '../src/'，
  // 于是对真实形态的判据这道闸形同虚设 —— 写单测时才发现。
  const businessImports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)]
    .map((m) => m[1] ?? '')
    .filter((p) => p.startsWith('.') && /(?:^|\/)src\//.test(p))
    .filter((p) => !p.includes(targetFile.replace(/\.ts$/, '.js')) && !p.includes('tools/builtin/index'));
  if (businessImports.length > 0) {
    return { ok: false, reason: `不许 import 目标模块以外的业务模块：${businessImports.join(', ')}` };
  }
  if (!source.includes(targetFile.replace(/\.ts$/, '.js'))) {
    return { ok: false, reason: `判据没有引用目标模块 ${targetFile}` };
  }

  // 机械闸：error.kind 的断言值必须落在锁定枚举内。
  //
  // 为什么必须在这一层拦：ToolErrorKind 是 10 值锁定枚举（src/types/error-kind.ts）。
  // 判据若断言 precondition_failed 这种"更贴切"的名字，基线那侧当然红（现状返回 invalid_args），
  // 自证红闸会判"真红"放行；接着 Agent 为了满足判据，把实现改成返回非法 kind → tsc TS2322，
  // 整次升级作废，还白烧三轮派单。实测就踩在这上面。
  // 机械闸在这里拦，比在采纳端拦便宜得多：出题当场重写，不用等派单。
  const kinds = ['invalid_args', 'not_found', 'security', 'timeout', 'rate_limit', 'network', 'upstream', 'mcp', 'circuit_open', 'internal'];
  const kindAssertions = [
    ...source.matchAll(/error\??\.kind\s*\)?\s*(?:\.toBe|\.toEqual|\.toStrictEqual|===|!==)\s*\(?\s*['"]([a-z_]+)['"]/g),
    ...source.matchAll(/kind\s*\)\s*\.toBe\(\s*['"]([a-z_]+)['"]/g),
  ].map((m) => m[1] ?? '');
  const illegalKinds = [...new Set(kindAssertions.filter((k) => k && !kinds.includes(k)))];
  if (illegalKinds.length > 0) {
    return {
      ok: false,
      reason: `判据断言了不存在的 error.kind：${illegalKinds.join(', ')}（合法值只有 ${kinds.join('/')}）`,
    };
  }

  // 机械闸：不许断言 summary 的文案。summary 是给人看的描述，中英文随实现变化，
  // 钉死它会把合法实现判成错，并把实现带偏（实测：判据要 'deleted'，中文摘要被改成英文）。
  const summaryAssertions = [
    ...source.matchAll(/\.summary\s*\)?\s*(?:\.toBe|\.toEqual|\.toContain|\.toMatch)\s*\(/g),
    ...source.matchAll(/summary\s*\)\s*\.(?:toBe|toEqual|toContain|toMatch)\(/g),
  ];
  if (summaryAssertions.length > 0) {
    return { ok: false, reason: '判据断言了 summary 文案 —— summary 是描述性文本，请断言行为（ok / 文件是否存在 / data 键）' };
  }

  // 机械闸：判据至少要有 1 条反向断言（期望失败/被拒）。
  //
  // 只有正向断言的判据是橡皮图章：实现「一律成功」也能让它绿，抓不住
  // 「改坏了还是绿」——judge-audit --strict 会据此判「不构成一次升级」。
  // 缺陷题的正向断言测「修好后应有的值」，反向断言测「不得等于错误值 / 非法输入被拒」，
  // 两者都必要。口径与 judge-audit.mjs 的 NEGATIVE 列表保持一致。
  const negativeAssertions = [
    /\.toBe\(\s*false\s*\)/, /\.toBeFalsy\(\)/, /\.rejects\b/, /\.toThrow\b/,
    /\.not\.toBe\(/, /\.not\.toEqual\(/, /\.not\.toContain\(/, /\.not\.toHaveLength\(/,
    /\.not\.toBeNull\(/, /\.not\.toBeUndefined\(/, /(?<!\.not)\.toBeNull\(\)/,
    /(?<!\.not)\.toBeUndefined\(\)/, /\.toHaveLength\(\s*0\s*\)/,
  ];
  if (!negativeAssertions.some((re) => re.test(source))) {
    return {
      ok: false,
      reason:
        '判据没有任何反向断言（期望失败/被拒）—— 只有正向断言是橡皮图章。至少加 1 条 .not.toBe / .toBe(false) / .rejects / .toThrow',
    };
  }

  return { ok: true };
}

/**
 * 从目标文件里抠出导出面（只给签名，不给实现）。
 *
 * 只给「导出名」是不够的：出题人拿到 `export class AgentLoopService` 之后，
 * 只能自己编构造参数与方法名（上一版就编出了 `new AgentLoopService({llm, tools})`
 * 和 `service.run()` 两个都不存在的东西）。
 * 所以这里额外给**构造器参数**与**公开方法签名**——给得越准，它编的机会越小；
 * 而「判据必须能编译」是最后那道兜底。
 */
export function exportsOf(targetFile: string): string {
  const abs = path.join(SERVER, targetFile);
  if (!existsSync(abs)) return '';
  const src = readFileSync(abs, 'utf8');
  const lines = src.split('\n');
  const names = [...src.matchAll(/export\s+(?:const|function|class|async function)\s+([A-Za-z0-9_]+)/g)].map((m) => m[1] ?? '');

  const classIdx = lines.findIndex((l) => /export\s+class\s+/.test(l));
  const ctor =
    classIdx >= 0
      ? lines.slice(classIdx, classIdx + 14).filter((l) => /constructor|private readonly|readonly /.test(l)).map((l) => l.trim())
      : [];

  const methods = lines
    .filter((l) => /^\s{2}(public\s+|async\s+|get\s+|set\s+)?[A-Za-z_]\w*\s*\(/.test(l))
    .filter((l) => !/^\s{2}(private|protected)\b/.test(l))
    .map((l) => l.trim())
    .slice(0, 18);

  const parts: string[] = [];
  if (names.length) parts.push(`导出名：${names.join(', ')}`);
  if (ctor.length) parts.push(`构造器与依赖注入：\n${ctor.join('\n')}`);
  if (methods.length) parts.push(`公开方法签名：\n${methods.join('\n')}`);
  return parts.join('\n');
}

/**
 * 抽取目标文件里真实的 inputSchema 块。
 *
 * 为什么必须给：出题人写探针时看不到 schema，就会自造调用形状——实测编出
 * `{ operations: [{ op: 'create', ... }] }`，而真实 API 是 `{ path, operation, content }`。
 * 探针一旦 invalid_args，A2.5 就判「没找到合法调用方式」，整份候选作废。
 * 把真实 schema 摆出来，它才能写出合法调用。
 */
export function schemaOf(targetFile: string): string {
  const abs = path.join(SERVER, targetFile);
  if (!existsSync(abs)) return '';
  const src = readFileSync(abs, 'utf8');
  const at = src.indexOf('inputSchema');
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  if (open < 0) return '';
  let depth = 0;
  let end = -1;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return '';
  const block = src.slice(open, end + 1);
  // 去掉描述性长串，只留字段与必填项——描述会把提示词撑爆。
  const slim = block
    .split('\n')
    .map((l) => l.replace(/description:\s*'(?:[^'\\]|\\.)*'/g, "description: '…'").replace(/description:\s*"(?:[^"\\]|\\.)*"/g, 'description: "…"'))
    .join('\n');
  return slim.length > 1800 ? slim.slice(0, 1800) + '\n…（截断）' : slim;
}

/** 判据草案必须能编译。返回前 8 条错误原文。 */
export function compileCheck(file: string): { ok: boolean; errors: string[] } {
  const r = spawnSync(
    'npx',
    [
      'tsc',
      '--noEmit',
      '--target', 'ES2022', '--lib', 'ES2022', '--module', 'nodenext',
      '--moduleResolution', 'nodenext', '--strict', '--skipLibCheck',
      '--noUncheckedIndexedAccess',
      '--types', 'node',
      // Windows 下 shell:true 不转义参数，路径里有空格（`新建文件夹 (2)`）会被拆断，
      // tsc 于是报 "File ... not found" —— 看起来像文件没了，其实是被命令行切碎了。
      process.platform === 'win32' ? `"${file}"` : file,
    ],
    { cwd: SERVER, encoding: 'utf8', shell: process.platform === 'win32', timeout: 180_000 },
  );
  if (r.status === 0) return { ok: true, errors: [] };
  const errors = `${r.stdout ?? ''}${r.stderr ?? ''}`
    .split('\n')
    .filter((l) => /error TS\d+/.test(l))
    .map((l) => l.trim())
    .slice(0, 8);
  return { ok: false, errors };
}
