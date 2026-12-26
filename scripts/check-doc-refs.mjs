#!/usr/bin/env node
/**
 * 文档引用可达性 · 只读检查（R1-C2，v2.80.0）。
 *
 * 为什么加这条闸：
 *   v4 手册正文此前**只在会话附件里**，而 `RSI-REVIEW-LOG-NEW.md` 已按「v4 第 N 轮」编号 47 处、
 *   `CAPABILITY-LEDGER.md` 引用 `v4 §8` 13 处、人格稿 `PERSONA-CODELENS-V1.md` 四处声明「配套手册」。
 *   引用在跑、载体不在仓库 = 任何人 clone 都拿不到执行协议，且改章节/改轮号后引用会静默失效。
 *   R1-C1 把正文原样入库到 docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md，本条闸保证**引用永远可解析**。
 *
 * 三项断言（全部可复算，不依赖网络）：
 *   D1 载体完整   —— 手册存在、文首 meta 必需键齐全、§0–§13 十四个章节标题齐全（标题数字从正文解析，不写死映射表）
 *   D2 引用可解析 —— 全仓 `git ls-files '*.md'` 内：`v4 §N` 的 N 必须是手册真实章节；
 *                    `v4 第 K 轮` 必须能落到仓库轮次记录（`轮 (K+round_offset)` 的标题或 docs/review/round<M>-*.md）
 *   D3 双向可达   —— 账本 §0 登记手册载体（`PERSONA-CODELENS-V1.md` 与用户原件逐字节一致、被 protected 判据钉死，
 *                    不能改它加链接，所以「载体登记」落在账本 + 手册附录反指人格稿与四本下游）
 *
 * 反假绿：D2 若扫到的引用数为 0，直接判 FAIL（"什么都没扫到"不算通过）。
 *
 * D0（2026-12-26 R58 融合轮）—— 远端 2cbf0f9 的「手册 v4.1 字节 + 附录链接」窄闸并入本闸，
 *   两份手册载体（docs/agent/…-v4.md / docs/prompt-book/…-v4.1.md）必须同时可解析，任一漂移即红。
 *
 * 退出码：0 = 全 PASS（允许 WARN）；1 = 存在 FAIL。
 * 用法：node scripts/check-doc-refs.mjs [--json] [--root=<dir>]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const json = process.argv.includes('--json');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const PLAYBOOK = 'docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md';
const PERSONA = 'PERSONA-CODELENS-V1.md';
const LEDGER = 'CAPABILITY-LEDGER.md';
const LOG = 'RSI-REVIEW-LOG-NEW.md';
/** meta 必需键：缺任一即视为"手册被改成了无来源的正文" */
const META_KEYS = ['source_file', 'source_sha256', 'version', 'ingested_at', 'ingested_by', 'round_offset'];
/** v4 正文章节：0 开工速查 … 13 任务交付（数量以附件正文为准，见 meta.source_lines） */
const REQUIRED_SECTIONS = Array.from({ length: 14 }, (_, i) => i);
/** 下游四本（附录取自 R1-C1 的入库清单） */
const DOWNSTREAM = ['PERSONA-CODELENS-V1.md', LOG, 'CAPABILITY-LEDGER.md', 'CODELENS-RUN-ISSUES.md'];

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const tracked = () => {
  try {
    return execFileSync('git', ['ls-files', '*.md'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch {
    // 非 git 环境（如导出的 tarball）退化为目录遍历，保持同语义
    const out = [];
    const walk = (dir) => {
      for (const ent of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        if (ent.name === 'node_modules' || ent.name === '.git') continue;
        const rel = path.posix.join(dir, ent.name);
        if (ent.isDirectory()) walk(rel);
        else if (ent.name.endsWith('.md')) out.push(rel);
      }
    };
    walk('.');
    return out;
  }
};

// ── D0：手册 v4.1 字节钉死 + 附录链接（远端 R68-C1 窄闸并入，双载体同时受闸）────────
const V41 = 'docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md';
const V41_SHA = '9fbd5615497df707b80034b4c9f656635cb4f2ee7c9d348ed9d7cfe2d8e47066';
const V41_BYTES = 34071;
if (!existsSync(path.join(ROOT, V41))) {
  add('D0', 'FAIL', `v4.1 手册未入库：${V41}（账本引用了载体但文件不在 = 引用悬空）`);
} else {
  const buf = readFileSync(path.join(ROOT, V41));
  const sha = createHash('sha256').update(buf).digest('hex');
  const bytesOk = buf.length === V41_BYTES && sha === V41_SHA;
  const links = [...buf.toString('utf8').matchAll(/\]\((\.[^)]+)\)/g)].map((m) => m[1]);
  const broken = links.filter((l) => !existsSync(path.join(ROOT, path.posix.normalize(path.posix.join('docs/prompt-book', l)))));
  add(
    'D0',
    bytesOk && !broken.length ? 'PASS' : 'FAIL',
    bytesOk && !broken.length
      ? `v4.1 手册字节与执行单一致（${V41_BYTES}B），附录下游引用 ${links.length} 条全部可解析`
      : `v4.1 手册不达标：bytes=${buf.length} sha256=${sha} 断链=${broken.join(',') || '无'}`,
  );
}

// ── D1：载体完整 ──────────────────────────────────────────────
if (!existsSync(path.join(ROOT, PLAYBOOK))) {
  add('D1', 'FAIL', `手册载体不存在：${PLAYBOOK}`);
} else {
  const body = read(PLAYBOOK);
  const metaBlock = /<!--\s*codelens-playbook-meta([\s\S]*?)-->/.exec(body);
  if (!metaBlock) {
    add('D1', 'FAIL', '文首缺少 codelens-playbook-meta 元信息块（无来源的正文不可作为手册）');
  } else {
    const meta = {};
    for (const line of metaBlock[1].split('\n')) {
      const m = /^\s*([a-z0-9_]+)\s*:\s*(.+?)\s*$/.exec(line);
      if (m) meta[m[1]] = m[2];
    }
    const missing = META_KEYS.filter((k) => !meta[k]);
    add(
      'D1',
      missing.length ? 'FAIL' : 'PASS',
      missing.length ? `meta 缺键：${missing.join(', ')}` : `meta 齐全（version=${meta.version}，round_offset=${meta.round_offset}）`,
    );
    globalThis.__meta = meta;
  }

  // 章节数字：从 `## N. ` 解析；`### ` 子节不参与（v4 的子节无编号）
  const sections = new Set(
    [...body.matchAll(/^##\s+(\d+)\.\s+/gm)].map((m) => Number(m[1])),
  );
  const missingSec = REQUIRED_SECTIONS.filter((n) => !sections.has(n));
  add(
    'D1',
    missingSec.length ? 'FAIL' : 'PASS',
    missingSec.length
      ? `缺章节：§${missingSec.join(', §')}（正文被裁剪？）`
      : `§0–§13 共 ${sections.size} 节齐全`,
    `解析到章节：${[...sections].sort((a, b) => a - b).join(',')}`,
  );
  globalThis.__sections = sections;
}

const meta = globalThis.__meta ?? {};
const sections = globalThis.__sections ?? new Set();
const offset = Number(meta.round_offset);
if (meta.round_offset && !Number.isInteger(offset)) add('D1', 'FAIL', `round_offset 非整数：${meta.round_offset}`);

// ── D2：引用可解析 ─────────────────────────────────────────────
/** 仓库轮次记录的可解析面：主日志标题 `轮 M`（1–3 级标题）或 docs/review/round<M>-*.md */
const logText = existsSync(path.join(ROOT, LOG)) ? read(LOG) : '';
const logRounds = new Set(
  [...logText.matchAll(/^#{1,3}\s*轮\s*(\d+)\b/gm)].map((m) => Number(m[1])),
);
const reviewDir = path.join(ROOT, 'docs/review');
const reviewRounds = new Set(
  existsSync(reviewDir)
    ? readdirSync(reviewDir)
        .map((f) => /^round(\d+)-/.exec(f))
        .filter(Boolean)
        .map((m) => Number(m[1]))
    : [],
);
const roundResolvable = (m) => logRounds.has(m) || reviewRounds.has(m);

const files = tracked().filter((f) => f !== PLAYBOOK);
const secRefs = [];
const roundRefs = [];
const decimalRefs = [];
for (const f of files) {
  let text;
  try {
    text = read(f);
  } catch {
    continue;
  }
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/v4\s*§\s*(\d+)(\.\d+)?/g)) {
      const rec = { file: f, line: i + 1, sec: Number(m[1]), sub: m[2] ?? '' };
      secRefs.push(rec);
      if (m[2]) decimalRefs.push(rec);
    }
    for (const m of line.matchAll(/v4\s*第\s*(\d+)\s*轮/g)) {
      roundRefs.push({ file: f, line: i + 1, v4Round: Number(m[1]) });
    }
  });
}

// 反假绿：扫到 0 条 = 解析规则失效或文件集为空，不能算通过
add(
  'D2',
  secRefs.length ? 'PASS' : 'FAIL',
  secRefs.length ? `v4 §N 引用 ${secRefs.length} 处，扫描 ${files.length} 个 md` : '未扫到任何 v4 §N 引用（规则失效或扫描面为空）',
);
const badSec = secRefs.filter((r) => !sections.has(r.sec));
add(
  'D2',
  badSec.length ? 'FAIL' : 'PASS',
  badSec.length
    ? `${badSec.length} 处 § 引用指向不存在的章节：` + [...new Set(badSec.map((r) => `§${r.sec}`))].join(',')
    : `§ 引用全部可解析（${new Set(secRefs.map((r) => r.sec)).size} 个不同章节）`,
  badSec.slice(0, 20).map((r) => `${r.file}:${r.line} §${r.sec}`).join(' | '),
);
if (decimalRefs.length) {
  add(
    'D2',
    'WARN',
    `${decimalRefs.length} 处子节号引用（如 §1.5），手册正文只有 §0–§13 无子节编号，仅校验到主节`,
    decimalRefs.slice(0, 10).map((r) => `${r.file}:${r.line} §${r.sec}${r.sub}`).join(' | '),
  );
}

add(
  'D2',
  roundRefs.length ? 'PASS' : 'FAIL',
  roundRefs.length ? `v4 第 K 轮 引用 ${roundRefs.length} 处` : '未扫到任何「v4 第 K 轮」引用',
);
if (!Number.isInteger(offset)) {
  add('D2', 'FAIL', '无法校验轮号映射：meta.round_offset 缺失或非法');
} else {
  const badRound = roundRefs.filter((r) => !roundResolvable(r.v4Round + offset));
  add(
    'D2',
    badRound.length ? 'FAIL' : 'PASS',
    badRound.length
      ? `${badRound.length} 处轮号引用落不到仓库轮次记录（v4 第 K 轮 ⇒ 轮 K+${offset}）：` +
        [...new Set(badRound.map((r) => `v4 第 ${r.v4Round} 轮→轮 ${r.v4Round + offset}`))].join(',')
      : `轮号引用全部可落到「轮 K+${offset}」的记录（标题或 docs/review/round*-*.md）`,
    badRound.slice(0, 20).map((r) => `${r.file}:${r.line} v4第${r.v4Round}轮`).join(' | '),
  );
}

// ── D3：双向可达 ───────────────────────────────────────────────
if (!existsSync(path.join(ROOT, LEDGER))) {
  add('D3', 'FAIL', `能力账本不存在：${LEDGER}`);
} else {
  const ledger = read(LEDGER);
  add(
    'D3',
    ledger.includes('CODELENS-EVOLUTION-PLAYBOOK-v4') ? 'PASS' : 'FAIL',
    ledger.includes('CODELENS-EVOLUTION-PLAYBOOK-v4')
      ? '账本已登记手册载体（§0 人格提示词段）'
      : `账本未登记手册载体（${LEDGER} 应包含 CODELENS-EVOLUTION-PLAYBOOK-v4）`,
  );
}
if (existsSync(path.join(ROOT, PLAYBOOK))) {
  const body = read(PLAYBOOK);
  const noBack = DOWNSTREAM.filter((d) => !body.includes(path.basename(d)));
  add(
    'D3',
    noBack.length ? 'FAIL' : 'PASS',
    noBack.length ? `手册附录未指回下游：${noBack.join(', ')}` : `手册附录指回 ${DOWNSTREAM.length} 本下游`,
  );
}

// ── 输出 ─────────────────────────────────────────────────────
const fails = results.filter((r) => r.status === 'FAIL');
if (json) {
  console.log(JSON.stringify({ ok: fails.length === 0, checks: results, secRefs: secRefs.length, roundRefs: roundRefs.length }, null, 2));
} else {
  for (const r of results) {
    console.log(`[${r.status}] ${r.check} ${r.msg}`);
    if (r.detail && r.status !== 'PASS') console.log(`        ${r.detail}`);
  }
  console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
}
process.exit(fails.length === 0 ? 0 : 1);
