import type { EvalProposal } from '../../src/services/eval/propose.js';

export const PROPOSALS: Record<string, EvalProposal> = {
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

    const agoMatch = s.match(/^(\\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago$/);
    if (agoMatch) {
      const n = parseInt(agoMatch[1], 10);
      const unit = agoMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000, month: 2592000000, year: 31536000000 };
      return toObj(new Date(base.getTime() - n * ms[unit]));
    }

    const inMatch = s.match(/^in\s+(\d+)\s*(second|minute|hour|day|week|month|year)s?$/);
    if (inMatch) {
      const n = parseInt(inMatch[1], 10);
      const unit = inMatch[2];
      const ms = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000, month: 2592000000, year: 31536000000 };
      return toObj(new Date(base.getTime() + n * ms[unit]));
    }

    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const lastMatch = s.match(/^last\s+(\w+)$/);
    if (lastMatch) {
      const targetDay = dayNames.indexOf(lastMatch[1]);
      if (targetDay === -1) throw new Error('Invalid day name');
      const currentDay = base.getDay();
      let diff = currentDay - targetDay;
      if (diff <= 0) diff += 7;
      return toObj(new Date(base.getTime() - diff * 86400000));
    }
    const nextMatch = s.match(/^next\s+(\w+)$/);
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
  },
};
