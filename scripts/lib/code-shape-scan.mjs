/**
 * 代码形态扫描与棘轮判定（纯逻辑层，不含 CLI 自证字样）。
 *
 * 口径：
 * - longLines：单行长度 > rules.maxLineLength（180）的行数；按 UTF-16 code unit 计（tab 算 1），
 *   行尾若有 '\r'（CRLF 检出）先剥掉再量，避免 Windows 换行把临界行推高。
 * - multiStatementLines：含 ≥2 条「语句列表直属语句」的行数（每行计 1，不是语句总数减一）。
 * - longFunctions：函数体 Block 行数 > rules.maxFunctionLines（60）的函数个数。
 */
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = Object.freeze({ maxLineLength: 180, maxStatementsPerLine: 1, maxFunctionLines: 60 });
export const METRICS = Object.freeze(['longLines', 'multiStatementLines', 'longFunctions']);
export const SCAN_DIRS = Object.freeze(['server/src', 'client/src']);

let cachedTs = null;

/** 从脚本自身所在仓库的 server/package.json 解析 typescript，绝不按 --root 夹具解析。 */
export function loadTypeScript() {
  if (cachedTs) return cachedTs;
  const serverPkg = fileURLToPath(new URL('../../server/package.json', import.meta.url));
  const loaders = [createRequire(serverPkg), createRequire(import.meta.url)];
  const errors = [];
  for (const req of loaders) {
    try {
      cachedTs = req('typescript');
      return cachedTs;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(`无法加载 typescript（server/node_modules）：${errors.join(' | ')}`);
}

function toPosix(p) {
  return p.split(path.sep).join('/').replaceAll('\\', '/');
}

function shouldSkipFile(name) {
  if (name.endsWith('.test.ts') || name.endsWith('.test.tsx') || name.endsWith('.d.ts')) return true;
  return !name.endsWith('.ts') && !name.endsWith('.tsx');
}

/** 递归收集目标源码，posix 相对路径稳定排序。 */
export function collectTargetFiles(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && !shouldSkipFile(entry.name)) {
        found.push(toPosix(path.relative(root, full)));
      }
    }
  };
  for (const rel of SCAN_DIRS) {
    const abs = path.join(root, rel);
    if (existsSync(abs) && statSync(abs).isDirectory()) walk(abs);
  }
  return found.sort();
}

function isLongFunction(ts, node) {
  const kinds = [
    ts.isFunctionDeclaration, ts.isFunctionExpression, ts.isArrowFunction,
    ts.isMethodDeclaration, ts.isGetAccessorDeclaration, ts.isSetAccessorDeclaration,
    ts.isConstructorDeclaration,
  ];
  return kinds.some((fn) => fn(node)) && Boolean(node.body && ts.isBlock(node.body));
}

function collectMetrics(ts, sourceFile, text, rules) {
  const longLines = text.split('\n')
    .map((raw) => (raw.endsWith('\r') ? raw.slice(0, -1) : raw))
    .filter((line) => line.length > rules.maxLineLength).length;
  const statementLines = new Map();
  let longFunctions = 0;
  const visit = (node) => {
    if (Array.isArray(node.statements)) {
      for (const stmt of node.statements) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(stmt.getStart(sourceFile));
        statementLines.set(line, (statementLines.get(line) || 0) + 1);
      }
    }
    if (isLongFunction(ts, node)) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
      const end = sourceFile.getLineAndCharacterOfPosition(node.body.end - 1).line;
      if (end - start + 1 > rules.maxFunctionLines) longFunctions += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  let multiStatementLines = 0;
  for (const count of statementLines.values()) {
    if (count >= rules.maxStatementsPerLine + 1) multiStatementLines += 1;
  }
  return { longLines, multiStatementLines, longFunctions };
}

/** 扫描整个根；语法错误或零目标文件抛错（由 CLI 转成 exit 2）。 */
export function scanRepository(root, requireAllDirs = false) {
  if (requireAllDirs) {
    for (const rel of SCAN_DIRS) {
      if (!existsSync(path.join(root, rel)) || !statSync(path.join(root, rel)).isDirectory()) throw new Error(`默认根扫描目录不存在或不是目录：${path.join(root, rel)}`);
    }
  }
  const ts = loadTypeScript();
  const targets = collectTargetFiles(root);
  if (targets.length === 0) throw new Error(`扫描目录 ${SCAN_DIRS.join(', ')} 下 0 个目标文件`);
  const files = {};
  for (const rel of targets) {
    const text = readFileSync(path.join(root, rel), 'utf8');
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
    if (sf.parseDiagnostics && sf.parseDiagnostics.length > 0) {
      const first = sf.parseDiagnostics[0];
      throw new Error(`语法解析失败 ${rel}: ${ts.flattenDiagnosticMessageText(first.messageText, '\n')}`);
    }
    files[rel] = collectMetrics(ts, sf, text, RULES);
  }
  return { files, fileCount: targets.length };
}

function isNonNegInt(n) {
  return Number.isInteger(n) && n >= 0;
}

export function validateBaseline(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('基线不是对象');
  if (value.version !== 1) throw new Error('基线 version 必须为 1');
  if (!value.rules || typeof value.rules !== 'object') throw new Error('基线缺少 rules');
  for (const [k, v] of Object.entries(RULES)) {
    if (!Number.isFinite(value.rules[k]) || value.rules[k] !== v) throw new Error(`基线 rules.${k} 非预期值`);
  }
  if (!value.files || typeof value.files !== 'object' || Array.isArray(value.files)) {
    throw new Error('基线缺少 files 对象');
  }
  for (const [file, counts] of Object.entries(value.files)) {
    if (!counts || typeof counts !== 'object' || !METRICS.every((m) => isNonNegInt(counts[m]))) {
      throw new Error(`基线条目计数非法：${file}`);
    }
  }
  return value;
}

/** 原生 JSON.parse 先保证严格语法合法；字符串 token 整体匹配，只把对象期望键位置的字符串当 key。 */
export function parseJsonStrictKeys(raw) {
  const value = JSON.parse(raw);
  const stack = [];
  for (const token of raw.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]/g) || []) {
    const top = stack[stack.length - 1];
    if (token === '{') stack.push({ keys: new Set(), isKey: true });
    else if (token === '[') stack.push({ keys: null, isKey: false });
    else if (token === '}' || token === ']') stack.pop();
    else if (token === ',' && top?.keys) top.isKey = true;
    else if (token.charCodeAt(0) === 34 && top?.keys && top.isKey) {
      const key = JSON.parse(token);
      if (top.keys.has(key)) throw new Error(`duplicate key: ${key}`);
      top.keys.add(key);
      top.isKey = false;
    }
  }
  return value;
}

export function readBaseline(file) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`无法读取基线 ${file}：${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return validateBaseline(parseJsonStrictKeys(raw));
  } catch (err) {
    throw new Error(`基线 JSON/schema 无效 ${file}：${err instanceof Error ? err.message : String(err)}`);
  }
}

function normalizeCounts(counts) {
  return {
    longLines: counts.longLines,
    multiStatementLines: counts.multiStatementLines,
    longFunctions: counts.longFunctions,
  };
}

export function buildBaseline(currentFiles) {
  const entries = Object.keys(currentFiles).sort()
    .filter((file) => METRICS.some((m) => currentFiles[file][m] > 0))
    .map((file) => [file, normalizeCounts(currentFiles[file])]);
  return { version: 1, rules: { ...RULES }, files: Object.fromEntries(entries) };
}

/** 纯函数：只报告超线违规；孤儿与已归零条目作为提示返回。 */
export function evaluate(currentFiles, baselineFiles) {
  const violations = [];
  const orphans = [];
  const graduated = [];
  for (const file of Object.keys(baselineFiles)) {
    const base = baselineFiles[file];
    const cur = currentFiles[file];
    if (!cur) {
      orphans.push(file);
      continue;
    }
    if (METRICS.every((m) => cur[m] === 0)) graduated.push(file);
  }
  for (const file of Object.keys(currentFiles).sort()) {
    const cur = currentFiles[file];
    const base = baselineFiles[file];
    if (!base) {
      if (METRICS.some((m) => cur[m] > 0)) {
        violations.push({
          type: 'unbaselined', file, current: { ...cur },
          message: `${file} 未入基线（实际 longLines=${cur.longLines}, multiStatementLines=${cur.multiStatementLines}, longFunctions=${cur.longFunctions}）：新文件/未豁免文件须 0 违规，请拆分而非加豁免`,
        });
      }
      continue;
    }
    for (const metric of METRICS) {
      if (cur[metric] > base[metric]) {
        violations.push({
          type: 'exceeded', file, metric, current: cur[metric], baseline: base[metric],
          message: `${file} ${metric} 超标：当前 ${cur[metric]} > 基线 ${base[metric]}`,
        });
      }
    }
  }
  return { violations, orphans, graduated };
}

const sumMetrics = (files) => Object.values(files)
  .reduce((acc, c) => acc + c.longLines + c.multiStatementLines + c.longFunctions, 0);

/** 只降不升：已有条目逐项 min；全 0 毕业、孤儿移除；绝不新增或改 rules/version。 */
export function tightenBaseline(baseline, currentFiles) {
  const files = {};
  const lowered = [];
  const removed = [];
  for (const file of Object.keys(baseline.files).sort()) {
    const base = baseline.files[file];
    const cur = currentFiles[file];
    if (!cur) {
      removed.push(file);
      continue;
    }
    const next = { longLines: Math.min(base.longLines, cur.longLines),
      multiStatementLines: Math.min(base.multiStatementLines, cur.multiStatementLines),
      longFunctions: Math.min(base.longFunctions, cur.longFunctions) };
    for (const m of METRICS) {
      if (next[m] < base[m]) lowered.push({ file, metric: m, before: base[m], after: next[m] });
    }
    if (METRICS.every((m) => next[m] === 0)) removed.push(file);
    else files[file] = next;
  }
  const nextBaseline = { version: baseline.version, rules: baseline.rules, files };
  const changed = lowered.length > 0 || removed.length > 0;
  return { baseline: nextBaseline, changed, lowered, removed,
    countsBefore: sumMetrics(baseline.files), countsAfter: sumMetrics(files) };
}
/** 原子写文本：tmp 与目标同目录，finally 清理 tmp（rename 成功后 tmp 已不存在，force 删除安全）。 */
export function writeTextAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}
/** 收紧落盘：.bak 始终保留（回滚后其内容也等于 beforeRaw）；写基线或写审计失败即原子回滚。 */
export function commitTighten(file, audit, nextRaw, entry, beforeRaw) {
  let bakWritten = false;
  try {
    copyFileSync(file, `${file}.bak`);
    bakWritten = true;
    writeTextAtomic(file, nextRaw);
    appendFileSync(audit, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (err) {
    try {
      writeTextAtomic(file, beforeRaw);
    } catch (rollbackErr) {
      throw new Error(`tighten rollback failed（file=${file}, bakWritten=${bakWritten}）：cause=${String(err)}; rollback=${String(rollbackErr)}`);
    }
    throw new Error(`tighten failed, baseline rolled back：${err instanceof Error ? err.message : String(err)}`);
  }
}
