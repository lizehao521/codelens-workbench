#!/usr/bin/env node
/**
 * 版本一致性 · 只读检查（C′ 阶段①）。
 *
 * 为什么先加「检查」而不是先改「引用」：
 *   仓库现在有 12 处版本字面量定义点（四包 package.json + 四 lock 的顶层与 packages[""].version），
 *   任何一处漏改都会出现「包 2.79.0、锁 2.78.1」的分叉。阶段①只做两件事——落 SSOT 文件 +
 *   一条可机检的只读校验；**零行为改动**（不参与构建、不被运行时 import）。阶段② 才把引用点改成读 SSOT。
 *
 * 六项对应 references/software-upgrade.md §3：
 *   V1 SSOT 唯一            —— SSOT 文件存在且是唯一「真源声明」（引用点允许存在，但必须等于 SSOT）
 *   V2 引用点 == SSOT       —— 12 处检查面逐处断言
 *   V3 semver 合法且单调    —— 按 major.minor.patch 比较，禁止字典序；与上一 release tag 比
 *   V4 tag ↔ CHANGELOG      —— 每个版本 tag 能在 CHANGELOG 反查到，孤儿即失败
 *   V5 单一 head            —— DB 迁移目录编号唯一 head（本仓库为 schema_migrations 编号序列）
 *   V6 契约显式标版本       —— SSOT 的 contract 字段存在且 == version（对外承诺版本）
 *
 * 退出码：0 = 全 PASS（允许 WARN）；1 = 存在 FAIL。
 * 用法：node scripts/check-version-ssot.mjs [--json]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const json = process.argv.includes('--json');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+][\w.]+)?$/;
const key = (v) => {
  const m = SEMVER.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const cmp = (a, b) => {
  const [x, y] = [key(a), key(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

// ── V1：SSOT 唯一（阶段② 收紧：手写定义点必须 == 1，生成物不计入）
const ssotPath = path.join(ROOT, 'version.json');
const ssot = existsSync(ssotPath) ? JSON.parse(read('version.json')) : {};
const V = String(ssot.version ?? '');
const generated = Array.isArray(ssot.generated) ? ssot.generated.map(String) : [];
/** 文档面：与 packages 同理，是「对外声明当前版本」的生成物（值由人按 SSOT 填，V2 逐处断言）。 */
const docsDeclared = [
  'README.md',
  'README.en.md',
  'docs/agent/CODELENS-MANUAL.md',
  'CHANGELOG.md',
  ...(Array.isArray(ssot.generated_docs) ? ssot.generated_docs.map(String) : []),
];

if (!existsSync(ssotPath)) {
  add('V1', 'FAIL', 'version.json 不存在（SSOT 缺失）');
} else if (generated.length === 0) {
  add('V1', 'FAIL', 'SSOT = version.json，但未声明 generated（生成物清单缺失，无法区分真值/副本）');
} else {
  // ① 生成物必须都等于 SSOT（否则「生成链」只是名义上的）
  const stale = [];
  for (const rel of generated) {
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) { stale.push(`${rel}=<缺失>`); continue; }
    const d = JSON.parse(read(rel));
    for (const v of [d.version, d.packages?.['']?.version]) {
      if (v !== undefined && v !== V) stale.push(`${rel}=${v}`);
    }
  }
  // ② 全仓扫描：除 version.json / 生成物 / 声明过的文档面之外，不得再有手写版本定义点
  const declared = new Set(['version.json', ...generated, ...docsDeclared]);
  const handWritten = [];
  if (V) {
    let files = [];
    try {
      files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\0').filter(Boolean);
    } catch { files = []; }
    const needle = new RegExp(`"version"\\s*:\\s*"${V.replace(/\./g, '\\.')}"|版本：\\*\\*${V.replace(/\./g, '\\.')}\\*\\*`);
    for (const rel of files) {
      if (declared.has(rel) || rel.startsWith('node_modules/')) continue;
      const abs = path.join(ROOT, rel);
      try {
        if (!existsSync(abs)) continue;
        const st = readFileSync(abs);
        if (st.length > 512 * 1024) continue;
        const text = st.toString('utf8');
        if (needle.test(text)) handWritten.push(rel);
      } catch { /* 二进制/不可读文件跳过 */ }
    }
  }
  const ok = stale.length === 0 && handWritten.length === 0;
  add(
    'V1',
    ok ? 'PASS' : 'FAIL',
    `SSOT = version.json；手写定义点 ${handWritten.length === 0 ? 1 : 1 + handWritten.length} 处` +
      `（生成物 ${generated.length} 个已声明、不计入：npm 强制 package.json.version 字段，理由见 version.json.generated_reason）`,
    stale.length === 0 && handWritten.length === 0
      ? ''
      : `生成链漂移：${stale.join('；') || '无'}；未登记的手写定义点：${handWritten.join('；') || '无'}`,
  );
}

// ── V2：12 处检查面逐处断言（只断言「值相等」，不改引用方式）
const refs = [];
const pushRef = (label, value) => refs.push({ label, value: String(value ?? '') });

for (const pkg of ['package.json', 'server/package.json', 'client/package.json', 'desktop/package.json']) {
  if (!existsSync(path.join(ROOT, pkg))) { pushRef(pkg, '<缺失>'); continue; }
  pushRef(pkg, JSON.parse(read(pkg)).version);
  const lockRel = pkg.replace('package.json', 'package-lock.json');
  pushRef(`${lockRel} (顶层)`, JSON.parse(read(lockRel)).version);
  pushRef(`${lockRel} (packages[""])`, JSON.parse(read(lockRel)).packages?.['']?.version);
}
// 子包在根 lock 里的条目只在存在时断言，避免造出不存在的检查面
const rootLock = JSON.parse(read('package-lock.json'));
for (const name of ['server', 'client', 'desktop']) {
  const ent = rootLock.packages?.[name];
  if (ent) pushRef(`package-lock.json (packages["${name}"])`, ent.version);
}

/** 文档面：只挑「对外声明当前版本」的位置，不把历史版本行当引用点。 */
const docChecks = [
  ['README.md', /版本以 `(?:version|package)\.json` 为准（(\d+\.\d+\.\d+)/g],
  ['README.en.md', /currently (\d+\.\d+\.\d+)\)/g],
  ['docs/agent/CODELENS-MANUAL.md', /^- 版本：\*\*(\d+\.\d+\.\d+)\*\*/gm],
  ['docs/agent/CODELENS-MANUAL.md', /^# CodeLens 自述手册（v(\d+\.\d+\.\d+)）/gm],
  ['CHANGELOG.md', /^## \[(\d+\.\d+\.\d+)\] -/gm],
];
for (const [rel, re] of docChecks) {
  if (!existsSync(path.join(ROOT, rel))) { pushRef(rel, '<缺失>'); continue; }
  const hits = [...read(rel).matchAll(re)].map((m) => m[1]);
  if (hits.length === 0) pushRef(`${rel}（未找到当前版本声明）`, '');
  else pushRef(`${rel} #${hits[0]}`, hits[0]);
}

const bad = refs.filter((r) => r.value !== V);
add(
  'V2',
  bad.length === 0 ? 'PASS' : 'FAIL',
  `引用点 ${refs.length} 处，等于 SSOT(${V}) ${refs.length - bad.length} 处`,
  bad.map((r) => `${r.label}=${r.value || '<空>'}`).join('；'),
);

// ── V3：semver 合法 + 与上一 release tag 单调
if (!key(V)) {
  add('V3', 'FAIL', `SSOT 版本 ${JSON.stringify(V)} 不是合法 semver`);
} else {
  let prev = null;
  try {
    const tags = execFileSync('git', ['tag', '--list', 'v*'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').map((t) => t.trim()).filter((t) => key(t.replace(/^v/, '')));
    const older = tags.filter((t) => cmp(t.replace(/^v/, ''), V) < 0).sort((a, b) => cmp(a.replace(/^v/, ''), b.replace(/^v/, '')));
    prev = older.length ? older[older.length - 1].replace(/^v/, '') : null;
  } catch { prev = null; }
  if (!prev) add('V3', 'PASS', `SSOT ${V} 合法；无更小版本 tag，单调性按「首版」通过`);
  else add('V3', cmp(V, prev) > 0 ? 'PASS' : 'FAIL', `semver 比较：${V} > ${prev} → ${cmp(V, prev) > 0}（major.minor.patch，非字典序）`);
}

// ── V4：tag ↔ CHANGELOG 四向可追溯（迁移脚本/契约文件由工程侧接入，这里先钉 tag↔CHANGELOG）
try {
  const body = read('CHANGELOG.md');
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').map((t) => t.trim()).filter(Boolean);
  const orphans = tags.filter((t) => !body.includes(t.replace(/^v/, '')));
  add('V4', orphans.length === 0 ? 'PASS' : 'FAIL', `版本 tag ${tags.length} 个，CHANGELOG 反查缺失 ${orphans.length} 个`, orphans.join('；'));
} catch (e) {
  add('V4', 'FAIL', `tag/CHANGELOG 反查失败：${e instanceof Error ? e.message : e}`);
}

// ── V5：单一 head（schema_migrations 编号序列）
// 本仓库的迁移不是独立 .sql 目录，而是 schema.ts 单一入口及其 DDL 分片 + migrations/ 目录内的编号序列。
// 批次 2.6 收口后：001 基础 DDL 在 `schema-ddl-*.ts`，002+ 内联迁移步骤在 `repositories/migrations/*.ts`，
// 故 V5 合并读取 schema.ts、DDL 分片与 migrations 目录（去重排序），避免外提迁移后漏扫成全空假红。
// 「分叉」在这里的等价定义：同一个编号被两条记录复用，或出现「新编号 ≤ 已应用最大编号」的回填。
const schemaRel = 'server/src/repositories/schema.ts';
const schemaDir = path.join(ROOT, 'server/src/repositories');
const migrationsDir = path.join(schemaDir, 'migrations');
if (!existsSync(path.join(ROOT, schemaRel))) {
  add('V5', 'FAIL', `${schemaRel} 不存在，无法断言迁移 head`);
} else {
  // 迁移名形如 `002-judge-deep-parent-run`，写入 schema_migrations(version, name)
  const shardRels = readdirSync(schemaDir)
    .filter((n) => n !== 'schema.ts' && /^schema-(?:ddl|migration-steps)-[a-z0-9-]+\.ts$/.test(n))
    .sort()
    .map((n) => `server/src/repositories/${n}`);
  const migrationRels = existsSync(migrationsDir)
    ? readdirSync(migrationsDir)
      .filter((n) => n.endsWith('.ts') && !n.endsWith('.d.ts') && !n.endsWith('.test.ts'))
      .sort()
      .map((n) => `server/src/repositories/migrations/${n}`)
    : [];
  const src = [schemaRel, ...shardRels, ...migrationRels].map((rel) => read(rel)).join('\n');
  const names = [...src.matchAll(/VALUES \(\s*(\d+)\s*,\s*'(\d{3}-[a-z0-9-]+)'/g)];
  const ids = names.map((m) => m[2].split('-')[0]).sort();
  const vers = names.map((m) => Number(m[1])).sort((a, b) => a - b);
  const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
  const ascending = vers.every((v, i) => i === 0 || v > vers[i - 1]);
  // 空扫描必须报 FAIL 而不是「空即通过」（防假绿）：一条迁移都读不到说明口径与实现对不上。
  const nonEmpty = ids.length > 0;
  add('V5', nonEmpty && dup.length === 0 && ascending ? 'PASS' : 'FAIL',
    `迁移编号 ${ids.length} 个（${ids[0] ?? '-'}..${ids[ids.length - 1] ?? '-'}），重复 ${dup.length} 个，编号单调=${ascending}，扫描非空=${nonEmpty}`,
    dup.join('；'));
}

// ── V6：契约版本显式
add(
  'V6',
  String(ssot.contract ?? '') === V ? 'PASS' : 'FAIL',
  `contract=${ssot.contract ?? '<缺失>'}；与 version 一致=${String(ssot.contract ?? '') === V}`,
);

const failed = results.filter((r) => r.status === 'FAIL');
if (json) {
  process.stdout.write(`${JSON.stringify({ ssot: V, results, ok: failed.length === 0 }, null, 2)}\n`);
} else {
  for (const r of results) process.stdout.write(`[${r.status}] ${r.check} ${r.msg}${r.detail ? `\n        ${r.detail}` : ''}\n`);
  process.stdout.write(failed.length === 0 ? `\n版本一致性六项：PASS（SSOT ${V}）\n` : `\n版本一致性六项：${failed.length} 项 FAIL\n`);
}
process.exit(failed.length === 0 ? 0 : 1);
