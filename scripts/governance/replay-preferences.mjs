#!/usr/bin/env node
/**
 * replay-preferences.mjs — 评审偏好回放（R54-C1 · 治理 · 对标差距 2：Learnings 跨轮偏好记忆）。
 *
 * 差距（CodeRabbit Knowledge Base：仓库/组织级记住评审偏好并回放）：CodeLens 已收口
 * 的评审口径只活在 `CAPABILITY-LEDGER.md §6` 与 `docs/review/round*.md` 的散文里 ——
 * 每轮诊断要重读大段文本才知道「这条口径踩过什么」。`policy.lessons` 是 judge 验证
 * 过的 agent 行为经验（注入预算见 `lesson-budget.ts`），不承载评审偏好；全仓
 * grep `preference` = 0。缺「机器可读 + 按改动文件回放」的机制。
 *
 * 本模块只做一件事：把已收口的评审口径读回来 ——
 *   注册表：`scripts/governance/review-preferences.json`（{id, topic, scope, preference, source}）
 *   回放：给定「本轮要改的文件」，返回命中的偏好（scope 是仓库相对 glob）。
 *
 * 边界（不得越界）：
 *   - 只做提示，**不参与 gate**（没有任何权重 / 放行语义；gate 口径在 cross-review.mjs）。
 *   - **不删 / 不改** findings —— 偏好不是豁免清单；静默洗绿仍被 R53-C1 口径禁止。
 *   - `--check` 是注册表自检（id 唯一 / topic 合法 / scope 非空 / source 存在），不是门禁。
 *
 * 用法：
 *   node scripts/governance/replay-preferences.mjs --files=server/src/services/agent/run-state-report.ts
 *   node scripts/governance/replay-preferences.mjs --files=a.ts,b.ts --topic=token --json
 *   node scripts/governance/replay-preferences.mjs --check
 *   node scripts/governance/replay-preferences.mjs --list
 * 退出码：0 成功 / 1 --check 不合格 / 2 用法或读取错误
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
export const REGISTER_PATH = resolve(HERE, 'review-preferences.json');
export const TOPICS = ['review', 'token', 'criteria', 'scope'];

/** 把仓库相对 glob 转成正则：`**` 跨目录、`*` 单段通配、`?` 单字符；其余按字面量（`.` 不得当通配）。 */
export function globToRegExp(glob) {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        out += '.*';
        i += 1;
      } else out += '[^/]*';
    } else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(out + '$');
}

/** 归一化仓库相对路径：反斜杠 → `/`，去 `./` 前缀与首斜杠。 */
export function normalizePath(file) {
  let s = String(file ?? '').replace(/\\/g, '/').trim();
  while (s.startsWith('./')) s = s.slice(2);
  return s.replace(/^\/+/, '');
}

/** 文件是否命中 scope（任一 glob）。 */
export function matchScope(file, scope) {
  const norm = normalizePath(file);
  if (!norm) return false;
  return (Array.isArray(scope) ? scope : []).some((g) => globToRegExp(String(g)).test(norm));
}

/**
 * 回放：给一组「本轮改动文件」，返回命中的偏好（按注册表顺序，按 id 去重）。
 * 每条带 `hits`（命中的输入文件）—— 回放可追溯，不是黑箱。
 */
export function replayPreferences(register, files, opts = {}) {
  const list = register && Array.isArray(register.preferences) ? register.preferences : [];
  const topic = opts.topic ? String(opts.topic) : null;
  const inputs = (Array.isArray(files) ? files : [files]).map(normalizePath).filter(Boolean);
  const matched = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    if (topic && p.topic !== topic) continue;
    const hits = inputs.filter((f) => matchScope(f, p.scope));
    if (hits.length === 0) continue;
    matched.push({
      id: p.id,
      topic: p.topic,
      scope: p.scope,
      preference: p.preference,
      source: p.source,
      since: p.since ?? null,
      hits,
    });
  }
  return { files: inputs, total: list.length, matched };
}

/** 注册表自检（`--check`）：不合格必须红（防「偏好账本」变成没人校验的散文）。 */
export function validateRegister(register, opts = {}) {
  const root = opts.root ?? REPO_ROOT;
  const problems = [];
  if (!register || typeof register !== 'object') return { ok: false, problems: ['注册表不是对象'] };
  const list = register.preferences;
  if (!Array.isArray(list) || list.length === 0) {
    return { ok: false, problems: ['preferences 为空（账本不能是空壳）'] };
  }
  const seen = new Set();
  const topicsSeen = new Set();
  list.forEach((p, i) => {
    const at = `preferences[${i}]`;
    if (!p || typeof p !== 'object') {
      problems.push(`${at}: 不是对象`);
      return;
    }
    if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,60}$/.test(p.id)) problems.push(`${at}: id 不是 kebab-case`);
    else if (seen.has(p.id)) problems.push(`${at}: id 重复 ${p.id}`);
    else seen.add(p.id);
    if (!TOPICS.includes(p.topic)) problems.push(`${at}: topic 非法（${p.topic}）`);
    else topicsSeen.add(p.topic);
    if (!Array.isArray(p.scope) || p.scope.length === 0 || p.scope.some((s) => typeof s !== 'string' || !s.trim())) {
      problems.push(`${at}: scope 必须是非空 glob 数组`);
    }
    if (typeof p.preference !== 'string' || p.preference.trim().length < 10) problems.push(`${at}: preference 太短（<10 字）`);
    if (typeof p.source !== 'string' || !p.source.trim()) problems.push(`${at}: source 缺失`);
    else if (!existsSync(resolve(root, p.source))) problems.push(`${at}: source 不存在（${p.source}）`);
  });
  return { ok: problems.length === 0, problems, topics: [...topicsSeen] };
}

function parseArgs(argv) {
  const a = { files: [], topic: null, json: false, check: false, list: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '--check') a.check = true;
    else if (s === '--list') a.list = true;
    else if (s === '--json') a.json = true;
    else if (s === '--help' || s === '-h') a.help = true;
    else if (s.startsWith('--files=')) a.files.push(...s.slice(8).split(','));
    else if (s === '--files') a.files.push(...String(argv[++i] ?? '').split(','));
    else if (s.startsWith('--topic=')) a.topic = s.slice(8);
    else if (s === '--topic') a.topic = String(argv[++i] ?? '');
    else {
      console.error(`未知参数: ${s}`);
      process.exit(2);
    }
  }
  a.files = a.files.map((f) => f.trim()).filter(Boolean);
  return a;
}

function loadRegister() {
  try {
    return JSON.parse(readFileSync(REGISTER_PATH, 'utf8'));
  } catch (err) {
    console.error(`[ERR] 读取注册表失败 ${REGISTER_PATH}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/governance/replay-preferences.mjs --files=a.ts,b.ts [--topic=token] [--json] | --check | --list');
    return;
  }
  const register = loadRegister();
  if (args.check) {
    const r = validateRegister(register);
    if (!r.ok) {
      console.error('[FAIL] 评审偏好注册表自检未通过：');
      for (const p of r.problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log(`[OK] 评审偏好注册表：${register.preferences.length} 条 / 主题 ${r.topics.join(', ')} / source 全部存在`);
    return;
  }
  if (args.list) {
    for (const p of register.preferences) {
      console.log(`[${p.topic}] ${p.id}`);
      console.log(`  ${p.preference}`);
      console.log(`  scope: ${p.scope.join(', ')} ｜ ${p.source}`);
    }
    return;
  }
  if (args.files.length === 0) {
    console.error('缺少 --files（或 --check / --list / --help）');
    process.exit(2);
  }
  const res = replayPreferences(register, args.files, { topic: args.topic });
  if (args.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  console.log(`回放：${res.matched.length}/${res.total} 条偏好命中（文件 ${res.files.length} 个${args.topic ? `，主题 ${args.topic}` : ''}）`);
  for (const m of res.matched) {
    console.log(`- [${m.topic}] ${m.id}`);
    console.log(`  ${m.preference}`);
    console.log(`  命中：${m.hits.join(', ')} ｜ 出处：${m.source}`);
  }
  if (res.matched.length === 0) console.log('（无命中：这轮改动的文件没有已收口的口径提醒）');
}

const invoked = process.argv[1] ? resolve(process.argv[1]) : '';
if (invoked === fileURLToPath(import.meta.url)) main();
