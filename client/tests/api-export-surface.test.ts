// 判据 F-16（API 统一出口）：业务层（src 下除 services 外的一切代码）不得绕过 services/api.ts
// 深链 api-*.ts 域文件；所有 API 调用必须经 `.../services/api`。
//
// 扫描范围：整个 client/src（递归），唯一豁免目录是 src/services —— 该目录内 api-*.ts 之间
// 需要互相深链（如各域文件 import api-http），属实现细节；新目录 / 新文件（plugins、workers、
// App.tsx、main.tsx …）自动进入扫描面，无需手工登记。
//
// 豁免理由（client/tests/** 不在扫描范围内）：单测需要直取未从 api.ts 再导出的内部符号
// （api-http-guard / redaction-parity 测 request / redactSecrets / SECRET_FIELD_RE /
// REQUEST_TIMEOUT_MS），故 tests 目录允许深链。本文件自身位于 tests/ 下，其反证样例里的
// `'../services/api-http'` 字面量因此不会自命中；若日后把守卫面扩到 tests，需改为拼接形式。
//
// 反证意图：若 src 下任一被守护文件再写回 `from '../services/api-http'`、裸副作用
// `import '../services/api-http'`、带 `.ts` 后缀、或模板串动态 `import(`../services/api-${x}`)`，
// 本测试立即转红；若 services/api.ts 漏掉某个 api-*.ts 的再导出，或漏导出 get / send / ApiError，
// 同样转红。纯静态扫描文件内容，不渲染任何组件。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT_ROOT = [resolve(process.cwd()), resolve(process.cwd(), 'client')].find((p) =>
  existsSync(join(p, 'src', 'services', 'api.ts')),
);
if (!CLIENT_ROOT) throw new Error(`找不到 client 根目录（cwd=${process.cwd()}）`);
const SRC = join(CLIENT_ROOT, 'src');
const SERVICES = join(SRC, 'services');

/** 唯一豁免的顶层目录：services 内部实现文件之间允许互相深链。 */
const EXEMPT_DIRS = ['services'];
const CODE_FILE_RE = /\.(ts|tsx)$/;
/**
 * 深链形态（四种写法都要命中）：
 *   - `from '.../services/api-xxx'`
 *   - 动态 `import('.../services/api-xxx')` / 模板串 `import(`.../services/api-${x}`)`
 *   - 裸副作用 `import '.../services/api-xxx'`
 * 路径段放宽为 `api-[a-z0-9-]+` 并允许 `.ts` 后缀，动态模板串以 `${...}` 分支兜住。
 */
const DEEP_IMPORT_RE =
  /(?:from\s+|import\s*\(\s*|import\s+)(['"`])[^'"`]*\/services\/api-(?:[a-z0-9-]+(?:\.ts)?|\$\{[^}]*\})[^'"`]*\1/g;
/** api.ts 里的再导出语句：`export * from './x'` 或 `export { ... } from './x'`。 */
const RE_EXPORT_RE = /export\s+(?:\*|\{[^}]*\})\s+from\s+'\.\/([^']+)'/g;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(abs));
    } else if (CODE_FILE_RE.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

describe('F-16 API 统一出口', () => {
  it('src 下（services 除外）不存在 services/api-<domain> 深链 import', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = relative(SRC, file);
      if (EXEMPT_DIRS.includes(rel.split(sep)[0])) continue;
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(DEEP_IMPORT_RE)) {
        offenders.push(`${rel} → ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('services/api.ts 再导出全部 api-*.ts（域文件走 export *，api-http 具名导出）', () => {
    const apiTs = readFileSync(join(SERVICES, 'api.ts'), 'utf8');
    const apiFiles = readdirSync(SERVICES).filter((f) => /^api-.+\.ts$/.test(f));
    expect(apiFiles.length).toBeGreaterThan(0);

    const reExported = new Set<string>();
    for (const match of apiTs.matchAll(RE_EXPORT_RE)) {
      reExported.add(match[1]);
    }
    const starReExported = new Set<string>();
    for (const match of apiTs.matchAll(/export\s+\*\s+from\s+'\.\/([^']+)'/g)) {
      starReExported.add(match[1]);
    }

    const missing = apiFiles
      .map((f) => f.replace(/\.ts$/, ''))
      .filter((mod) => !reExported.has(mod));
    expect(missing).toEqual([]);

    const starMissing = apiFiles
      .map((f) => f.replace(/\.ts$/, ''))
      .filter((mod) => mod !== 'api-http' && !starReExported.has(mod));
    expect(starMissing).toEqual([]);
  });

  it('services/api.ts 显式导出 get / send / ApiError（api-http 三件套）', () => {
    const apiTs = readFileSync(join(SERVICES, 'api.ts'), 'utf8');
    const named = apiTs.match(/export\s*\{([^}]*)\}\s*from\s*'\.\/api-http'/);
    expect(named).not.toBeNull();
    const names = (named?.[1] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    expect(names).toContain('ApiError');
    expect(names).toContain('get');
    expect(names).toContain('send');
  });

  it('反证：深链检测正则命中旧写法与放宽形态（判据本身不是空转）', () => {
    const hits = [
      "import { get } from '../services/api-http';",
      "import '../services/api-http';",
      "import { get } from '../services/api-judge.ts';",
      "const m = await import('../src/services/api-tools');",
      'const m = await import(`../services/api-${domain}`);',
    ];
    for (const sample of hits) {
      expect(sample.match(DEEP_IMPORT_RE), sample).not.toBeNull();
    }
    const ok = "import { get } from '../services/api';";
    expect(ok.match(DEEP_IMPORT_RE)).toBeNull();
    expect("import { x } from '../utils/api-helper';".match(DEEP_IMPORT_RE)).toBeNull();
  });
});
