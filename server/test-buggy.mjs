import { runSourceCases } from './dist/services/eval/runner.js';

function timeObj(year, month, day, hour, minute = 0, second = 0, ms = 0) {
  return { year, month, day, hour, minute, second, ms };
}

const buggy = `module.exports = {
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
}`;

const cases = [
  { name: 'now', args: ['now', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 20, 0, 0, 0) },
  { name: '2 hours ago', args: ['2 hours ago', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 18, 0, 0, 0) },
  { name: 'in 3 days', args: ['in 3 days', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 18, 20, 0, 0, 0) },
  { name: 'last monday', args: ['last monday', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 8, 20, 0, 0, 0) },
  { name: '1 month ago', args: ['1 month ago', '2024-01-15T12:00:00.000Z'], expected: timeObj(2023, 12, 16, 20, 0, 0, 0) },
  { name: 'in 1 year', args: ['in 1 year', '2024-01-15T12:00:00.000Z'], expected: timeObj(2025, 1, 14, 20, 0, 0, 0) },
  { name: 'next friday', args: ['next friday', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 19, 20, 0, 0, 0) },
  { name: 'today', args: ['today', '2024-01-15T12:00:00.000Z'], expected: timeObj(2024, 1, 15, 0, 0, 0, 0) },
  { name: 'invalid input throws', args: ['not a time', '2024-01-15T12:00:00.000Z'], throws: 'Unrecognized' },
];

const result = runSourceCases(buggy, 'parseRelativeTime', cases, '<test>');
console.log('Buggy Passed:', result.passed, '/', result.total);
console.log('Failures:');
for (const f of result.failures) {
  console.log('  -', f.name, '| expected:', f.expected, '| actual:', f.actual);
}
