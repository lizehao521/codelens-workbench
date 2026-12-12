import { runSourceCases } from './dist/services/eval/runner.js';

// Fix the reference implementation
const reference = `module.exports = {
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
      // Ensure global flag for matchAll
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
      const limit = (options && options.limit) || 0;
      return { ok: true, parts: input.split(regex, limit) };
    }
    throw new Error('Unknown mode: ' + mode);
  }
};`;

const buggy = `module.exports = {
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
      // BUG: doesn't handle global flag properly
      return { ok: true, result: input.replace(regex, replacement) };
    }
    if (mode === 'replaceAll') {
      const replacement = (options && options.replacement) || '';
      // BUG: doesn't ensure global flag
      const globalRegex = new RegExp(pattern, flags);
      return { ok: true, result: input.replace(globalRegex, replacement) };
    }
    if (mode === 'split') {
      const limit = (options && options.limit) || 0;
      return { ok: true, parts: input.split(regex, limit) };
    }
    throw new Error('Unknown mode: ' + mode);
  }
};`;

const publicCases = [
  { name: 'basic match', args: ['\\d+', 'abc123def', { mode: 'match' }], expected: { ok: true, matched: true, match: '123', groups: null, index: 3, input: 'abc123def' } },
  { name: 'match all', args: ['\\d+', '1 22 333', { mode: 'matchAll' }], expected: { ok: true, matched: true, matches: [{ match: '1', groups: null, index: 0 }, { match: '22', groups: null, index: 2 }, { match: '333', groups: null, index: 5 }] } },
  { name: 'replace', args: ['\\s+', 'a b  c', { mode: 'replace', replacement: '-' }], expected: { ok: true, result: 'a-b  c' } },
];

const hiddenCases = [
  { name: 'test mode', args: ['^abc', 'abcdef', { mode: 'test' }], expected: { ok: true, matched: true, groups: null } },
  { name: 'replaceAll with global', args: ['\\s', 'a b c', { mode: 'replaceAll', replacement: '_' }], expected: { ok: true, result: 'a_b_c' } },
  { name: 'split', args: [',', 'a,b,c', { mode: 'split' }], expected: { ok: true, parts: ['a', 'b', 'c'] } },
  { name: 'named groups', args: ['(?<year>\\d{4})-(?<month>\\d{2})', '2024-01', { mode: 'match' }], expected: { ok: true, matched: true, match: '2024-01', groups: { year: '2024', month: '01' }, index: 0, input: '2024-01' } },
  { name: 'invalid regex throws', args: ['[', 'test', { mode: 'match' }], throws: 'Invalid regex' },
];

console.log('=== Reference ===');
const refResult = runSourceCases(reference, 'regexOps', [...publicCases, ...hiddenCases], '<test>');
console.log('Passed:', refResult.passed, '/', refResult.total);
for (const f of refResult.failures) {
  console.log('  -', f.name, '| expected:', f.expected, '| actual:', f.actual);
}

console.log('\n=== Buggy ===');
const buggyResult = runSourceCases(buggy, 'regexOps', [...publicCases, ...hiddenCases], '<test>');
console.log('Passed:', buggyResult.passed, '/', buggyResult.total);
for (const f of buggyResult.failures) {
  console.log('  -', f.name, '| expected:', f.expected, '| actual:', f.actual);
}
