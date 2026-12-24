// 静态断言（Phase 12；R8-C11 修闸）：
// 1) README「## 环境变量」表必须与 env.ts 的校验 schema 键一一对应：
//    - 递归展开 `...XxxSchema`（AGENT_SLICE_ENV_SCHEMA / FULLSTACK_ADAPT_SCHEMA / POST_SYNC_VERIFY_SCHEMA）；
//    - 识别同行多键（如 CHECKPOINT_RETENTION_MB / DB_MAINTENANCE_INTERVAL_HOURS）。
// 2) 独立模块读取的 env 键（如 admin-token.ts 的 ADMIN_TOKEN）须在 README 环境变量节登记
//    （可入表，也可写进口径说明），既不判缺失也不判多余。
// 3) .gitignore 的有效行（非注释）必须忽略 desktop/release 产物目录。
// 运行：node scripts/assert-env-docs.mjs
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(root, 'server/src/config/env.ts');
const STANDALONE_MODULE = path.join(root, 'server/src/config/admin-token.ts');

/** 相对 import 说明符 → 实际存在的 ts 源文件（TS 的 .js 后缀指向 .ts 源）。 */
function resolveTsModule(base) {
  const candidates = [base, base.replace(/\.js$/, '.ts'), `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** 解析 `import { A, B } from './x.js'` → Map<符号, 目标文件>（只收相对且可解析的模块）。 */
function collectImports(file) {
  const source = readFileSync(file, 'utf8');
  const imports = new Map();
  for (const m of source.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const target = resolveTsModule(path.resolve(path.dirname(file), spec));
    if (!target) continue;
    for (const raw of m[1].split(',')) {
      const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
      if (name) imports.set(name, target);
    }
  }
  return imports;
}

// envSchema 键：`KEY: z.`（不锚行首 → 同行多键也识别）+ `...XxxSchema` 递归展开。
const schemaKeys = new Set();
const visited = new Set();
function collectSchemaKeys(file) {
  if (visited.has(file)) return;
  visited.add(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(/(?:^|[,{\s])([A-Z][A-Z0-9_]+)\s*:\s*z\./g)) schemaKeys.add(m[1]);
  const imports = collectImports(file);
  for (const m of source.matchAll(/\.\.\.\s*([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    const target = imports.get(m[1]);
    if (target) collectSchemaKeys(target);
  }
}
collectSchemaKeys(ENV_FILE);

// 独立读取键：不在 env.ts schema 内、由独立模块直接从 process.env / 入参读取的键（目前只有 ADMIN_TOKEN）。
const standaloneKeys = new Set();
if (existsSync(STANDALONE_MODULE)) {
  const source = readFileSync(STANDALONE_MODULE, 'utf8');
  for (const m of source.matchAll(/(?:process\.env|source|env)\.([A-Z][A-Z0-9_]+)/g)) standaloneKeys.add(m[1]);
}

const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
// 只取「## 环境变量」到下一个「## 」之间的表格与说明。
const section = (readme.split('## 环境变量')[1] ?? '').split('\n## ')[0] ?? '';
const tableKeys = [...section.matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/gm)].map((m) => m[1]);

const gitignore = readFileSync(path.join(root, '.gitignore'), 'utf8');
const activeIgnoreLines = gitignore.split('\n').filter((line) => !line.trim().startsWith('#'));

let failed = false;
if (schemaKeys.size === 0) {
  console.error('env.ts 解析到 0 个 schema 键——解析口径失效，不算通过');
  process.exit(2);
}

const missing = [...schemaKeys].filter((k) => !tableKeys.includes(k));
const extra = tableKeys.filter((k) => !schemaKeys.has(k) && !standaloneKeys.has(k));
const undocumentedStandalone = [...standaloneKeys].filter((k) => !new RegExp(`\`${k}\``).test(section));

if (missing.length) { console.error('README 环境变量表缺失:', missing.join(', ')); failed = true; }
if (extra.length) { console.error('README 环境变量表多余:', extra.join(', ')); failed = true; }
if (undocumentedStandalone.length) { console.error('README 环境变量节未登记独立读取键:', undocumentedStandalone.join(', ')); failed = true; }
if (!activeIgnoreLines.some((line) => /desktop\/release/.test(line))) {
  console.error('.gitignore 未忽略 desktop/release（注释行不算）');
  failed = true;
}

console.log(`env schema 键数=${schemaKeys.size}，README 表项数=${tableKeys.length}，独立读取键=${standaloneKeys.size}`);
if (failed) process.exit(1);
console.log('OK: README env 表与 env.ts schema（含展开/同行键）一致，独立读取键已登记，且 .gitignore 已忽略 desktop/release');
