module.exports = {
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
};