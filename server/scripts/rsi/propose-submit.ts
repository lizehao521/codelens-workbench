/**
 * propose-submit.ts — 直接提交预制的 RSI 扩题提案
 *
 * 用法：
 *   npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing,regex_operations
 *   npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing
 *   npx tsx scripts/rsi/propose-submit.ts --list
 */

import { validateProposal, promoteProposal, type EvalProposal } from '../../src/services/eval/propose.js';
import { allSuites } from '../../src/services/eval/suites.js';
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const SANDBOX_ROOT = path.join(ROOT, 'server', 'workspace');

// 辅助函数：创建时间对象（用于预期值，GMT+8 时区）
function timeObj(year, month, day, hour, minute = 0, second = 0, ms = 0) {
  return { year, month, day, hour, minute, second, ms };
}

// 提案定义
const PROPOSALS: Record<string, EvalProposal> = {
  relative_time_parsing: {
    id: 'relative_time_parsing',
    title: '相对时间表达式解析：支持 "2 hours ago"、"in 3 days"、"last Monday" 等自然语言时间',
    exportName: 'parseRelativeTime',
    reference: `module.exports = {
  parseRelativeTime: function(input, anchor) {
    if (typeof input !== 'string') throw new Error('Input must be a string');
    const base = typeof anchor === 'string' ? new Date(anchor) : (anchor instanceof Date ? anchor : new Date());
    const s = input.trim().toLowerCase();

    if (s === 'now' || s === 'just now') return toObj(base);

    const agoMatch = s.match(/^(\\d+)\\s*(second|minute|hour|day|week|month|year)s?\\s+ago$/);
    if (agoMatch) {
      const n = parseInt(agoMatch[1], 10);
      const unit = agoMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000, month: 2592000000, year: 31536000000 };
      return toObj(new Date(base.getTime() - n * ms[unit]));
    }

    const inMatch = s.match(/^in\\s+(\\d+)\\s*(second|minute|hour|day|week|month|year)s?$/);
    if (inMatch) {
      const n = parseInt(inMatch[1], 10);
      const unit = inMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000, month: 2592000000, year: 31536000000 };
      return toObj(new Date(base.getTime() + n * ms[unit]));
    }

    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const lastMatch = s.match(/^last\\s+(\\w+)$/);
    if (lastMatch) {
      const targetDay = dayNames.indexOf(lastMatch[1]);
      if (targetDay === -1) throw new Error('Invalid day name');
      const currentDay = base.getDay();
      let diff = currentDay - targetDay;
      if (diff <= 0) diff += 7;
      return toObj(new Date(base.getTime() - diff * 86400000));
    }
    const nextMatch = s.match(/^next\\s+(\\w+)$/);
    if (nextMatch) {
      const targetDay = dayNames.indexOf(nextMatch[1]);
      if (targetDay === -1) throw new Error('Invalid day name');
      const currentDay = base.getDay();
      let diff = targetDay - currentDay;
      if (diff <= 0) diff += 7;
      return toObj(new Date(base.getTime() + diff * 86400000));
    }

    if (s === 'today') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate()));
    if (s === 'tomorrow') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1));
    if (s === 'yesterday') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1));

    throw new Error('Unrecognized relative time format');
  }
};

function toObj(d) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), ms: d.getMilliseconds() };
}`,
    buggy: `module.exports = {
  parseRelativeTime: function(input, anchor) {
    if (typeof input !== 'string') throw new Error('Input must be a string');
    const base = typeof anchor === 'string' ? new Date(anchor) : (anchor instanceof Date ? anchor : new Date());
    const s = input.trim().toLowerCase();

    if (s === 'now' || s === 'just now') return toObj(base);

    // BUG: missing "month" and "year" in unit map
    const agoMatch = s.match(/^(\\d+)\\s*(second|minute|hour|day|week)s?\\s+ago$/);
    if (agoMatch) {
      const n = parseInt(agoMatch[1], 10);
      const unit = agoMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000 };
      return toObj(new Date(base.getTime() - n * ms[unit]));
    }

    const inMatch = s.match(/^in\\s+(\\d+)\\s*(second|minute|hour|day|week)s?$/);
    if (inMatch) {
      const n = parseInt(inMatch[1], 10);
      const unit = inMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000 };
      return toObj(new Date(base.getTime() + n * ms[unit]));
    }

    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const lastMatch = s.match(/^last\\s+(\\w+)$/);
    if (lastMatch) {
      const targetDay = dayNames.indexOf(lastMatch[1]);
      if (targetDay === -1) throw new Error('Invalid day name');
      const currentDay = base.getDay();
      let diff = currentDay - targetDay;
      if (diff <= 0) diff += 7;
      return toObj(new Date(base.getTime() - diff * 86400000));
    }
    const nextMatch = s.match(/^next\\s+(\\w+)$/);
    if (nextMatch) {
      const targetDay = dayNames.indexOf(nextMatch[1]);
      if (targetDay === -1) throw new Error('Invalid day name');
      const currentDay = base.getDay();
      let diff = targetDay - currentDay;
      if (diff <= 0) diff += 7;
      return toObj(new Date(base.getTime() + diff * 86400000));
    }

    if (s === 'today') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate()));
    if (s === 'tomorrow') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1));
    if (s === 'yesterday') return toObj(new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1));

    throw new Error('Unrecognized relative time format');
  }
};

function toObj(d) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), ms: d.getMilliseconds() };
}`,
    publicCases: [
      { name: 'now', args: ['now', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 20, 0, 0, 0) },
      { name: '2 hours ago', args: ['2 hours ago', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 18, 0, 0, 0) },
      { name: 'in 3 days', args: ['in 3 days', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 18, 20, 0, 0, 0) },
      { name: 'last monday', args: ['last monday', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 8, 20, 0, 0, 0) },
      { name: '1 month ago', args: ['1 month ago', '2024-01-15T12:00:00.000Z'], expected: timeObj(2023, 12, 16, 20, 0, 0, 0) },
    ],
    hiddenCases: [
      { name: 'in 1 year', args: ['in 1 year', '2024-01-15T12:00:00.000Z'], expected: timeObj(2025, 1, 14, 20, 0, 0, 0) },
      { name: 'next friday', args: ['next friday', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 19, 20, 0, 0, 0) },
      { name: 'today', args: ['today', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 0, 0, 0, 0) },
      { name: 'invalid input throws', args: ['not a time', '2024-01-15T12:00:00.000Z'], throws: 'Unrecognized' },
    ],
    sourceUrls: ['https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date'],
  },

  regex_operations: {
    id: 'regex_operations',
    title: '正则操作工具：编译、匹配、替换、分组提取、性能基准',
    exportName: 'regexOps',
    reference: `module.exports = {
  regexOps: function(pattern, input, options) {
    if (typeof pattern !== 'string') throw new Error('Pattern must be a string');
    if (typeof input !== 'string') throw new Error('Input must be a string');
    const flags = (options && options.flags) || '';
    let regex;
    try { regex = new RegExp(pattern, flags); } catch (e) { throw new Error('Invalid regex: ' + e.message); }

    const mode = (options && options.mode) || 'match';
    if (mode === 'test') {
      return { ok: true, matched: regex.test(input), groups: null };
    }
    if (mode === 'match') {
      const m = input.match(regex);
      if (!m) return { ok: true, matched: false, groups: null };
      return { ok: true, matched: true, match: m[0], groups: m.groups || null, index: m.index, input: m.input };
    }
    if (mode === 'matchAll') {
      const globalRegex = new RegExp(pattern, (flags || '') + (flags.includes('g') ? '' : 'g'));
      const matches = [];
      for (const m of input.matchAll(globalRegex)) {
        matches.push({ match: m[0], groups: m.groups || null, index: m.index });
      }
      return { ok: true, matched: matches.length > 0, matches };
    }
    if (mode === 'replace') {
      const replacement = (options && options.replacement) || '';
      return { ok: true, result: input.replace(regex, replacement) };
    }
    if (mode === 'replaceAll') {
      const replacement = (options && options.replacement) || '';
      const globalRegex = new RegExp(pattern, (flags || '') + (flags.includes('g') ? '' : 'g'));
      return { ok: true, result: input.replace(globalRegex, replacement) };
    }
    if (mode === 'split') {
      const limit = (options && options.limit) || undefined;
      return { ok: true, parts: input.split(regex, limit) };
    }
    throw new Error('Unknown mode: ' + mode);
  }
};`,
    buggy: `module.exports = {
  regexOps: function(pattern, input, options) {
    if (typeof pattern !== 'string') throw new Error('Pattern must be a string');
    if (typeof input !== 'string') throw new Error('Input must be a string');
    const flags = (options && options.flags) || '';
    let regex;
    try { regex = new RegExp(pattern, flags); } catch (e) { throw new Error('Invalid regex: ' + e.message); }

    const mode = (options && options.mode) || 'match';
    // BUG: missing 'test' mode handling
    if (mode === 'match') {
      const m = input.match(regex);
      if (!m) return { ok: true, matched: false, groups: null };
      return { ok: true, matched: true, match: m[0], groups: m.groups || null, index: m.index, input: m.input };
    }
    if (mode === 'matchAll') {
      const matches = [];
      for (const m of input.matchAll(regex)) {
        matches.push({ match: m[0], groups: m.groups || null, index: m.index });
      }
      return { ok: true, matched: matches.length > 0, matches };
    }
    if (mode === 'replace') {
      const replacement = (options && options.replacement) || '';
      return { ok: true, result: input.replace(regex, replacement) };
    }
    if (mode === 'replaceAll') {
      const replacement = (options && options.replacement) || '';
      // BUG: doesn't ensure global flag
      const globalRegex = new RegExp(pattern, flags);
      return { ok: true, result: input.replace(globalRegex, replacement) };
    }
    if (mode === 'split') {
      const limit = (options && options.limit) || undefined;
      return { ok: true, parts: input.split(regex, limit) };
    }
    throw new Error('Unknown mode: ' + mode);
  }
};`,
    publicCases: [
      { name: 'basic match', args: ['\\d+', 'abc123def', { mode: 'match' }], expected: { ok: true, matched: true, match: '123', groups: null, index: 3, input: 'abc123def' } },
      { name: 'match all', args: ['\\d+', '1 22 333', { mode: 'matchAll' }], expected: { ok: true, matched: true, matches: [{ match: '1', groups: null, index: 0 }, { match: '22', groups: null, index: 2 }, { match: '333', groups: null, index: 5 }] } },
      { name: 'replace', args: ['\\s+', 'a b  c', { mode: 'replace', replacement: '-' }], expected: { ok: true, result: 'a-b  c' } },
    ],
    hiddenCases: [
      { name: 'test mode', args: ['^abc', 'abcdef', { mode: 'test' }], expected: { ok: true, matched: true, groups: null } },
      { name: 'replaceAll with global', args: ['\\s', 'a b c', { mode: 'replaceAll', replacement: '_' }], expected: { ok: true, result: 'a_b_c' } },
      { name: 'split', args: [',', 'a,b,c', { mode: 'split' }], expected: { ok: true, parts: ['a', 'b', 'c'] } },
      { name: 'named groups', args: ['(?<year>\\d{4})-(?<month>\\d{2})', '2024-01', { mode: 'match' }], expected: { ok: true, matched: true, match: '2024-01', groups: { year: '2024', month: '01' }, index: 0, input: '2024-01' } },
      { name: 'invalid regex throws', args: ['[', 'test', { mode: 'match' }], throws: 'Invalid regex' },
    ],
    sourceUrls: ['https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_Expressions'],
  },
};

function parseArgs(): { proposals: string[]; list: boolean } {
  const args = process.argv.slice(2);
  let proposals: string[] = [];
  let list = false;
  for (const arg of args) {
    if (arg === '--list') list = true;
    else if (arg.startsWith('--proposals=')) proposals = arg.slice('--proposals='.length).split(',').map(s => s.trim()).filter(Boolean);
  }
  return { proposals, list };
}

async function main(): Promise<void> {
  const { proposals, list } = parseArgs();

  if (list) {
    console.log('可用提案:');
    for (const key of Object.keys(PROPOSALS)) {
      console.log(`  ${key}: ${PROPOSALS[key].title}`);
    }
    return;
  }

  if (proposals.length === 0) {
    console.error('用法: npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing,regex_operations');
    console.error('      npx tsx scripts/rsi/propose-submit.ts --list');
    process.exit(1);
  }

  // 获取现有套件 ID（内置 + 已晋升）
  const existingIds = allSuites(SANDBOX_ROOT).map(s => s.id);
  console.log(`现有套件 (${existingIds.length}): ${existingIds.join(', ')}`);

  for (const id of proposals) {
    const proposal = PROPOSALS[id];
    if (!proposal) {
      console.error(`未知提案: ${id}`);
      process.exit(1);
    }

    console.log(`\n=== 提交提案: ${id} ===`);
    console.log(`标题: ${proposal.title}`);

    const validation = validateProposal(proposal, existingIds);

    // 审计落盘
    const propDir = path.join(ROOT, 'data', 'eval-proposals');
    mkdirSync(propDir, { recursive: true });
    writeFileSync(
      path.join(propDir, `${id}.json`),
      `${JSON.stringify({ ...proposal, validation, at: new Date().toISOString() }, null, 2)}\n`,
      'utf8',
    );

    const failed = validation.checks.filter(c => !c.ok);
    if (validation.accepted) {
      const promoted = promoteProposal(SANDBOX_ROOT, proposal);
      console.log(`✅ 提案通过并已晋升: ${id}`);
      console.log(`   变异杀死率: ${(validation.mutation.score * 100).toFixed(0)}%`);
      console.log(`   待修实现: ${promoted.implPath}`);
      console.log(`   套件定义: ${promoted.suitePath}`);
    } else {
      console.log(`❌ 提案未通过: ${id}`);
      for (const c of failed) {
        console.log(`   - ${c.name}: ${c.detail}`);
      }
    }
    console.log(`   变异详情: killed ${validation.mutation.killed}/${validation.mutation.total} (${(validation.mutation.score * 100).toFixed(0)}%)`);
    if (validation.mutation.survivors.length) {
      console.log(`   存活变异体: ${validation.mutation.survivors.join(', ')}`);
    }
  }

  console.log('\n=== 提交完成 ===');
}

main().catch(e => { console.error('FATAL:', e); process.exit(1); });
