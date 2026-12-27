import { readFileSync } from 'node:fs';

const ROOT = process.cwd().replace(/\\/g, '/').replace(/\/server$/, '');
const BL = JSON.parse(readFileSync(`${ROOT}/scripts/file-size-baseline.json`, 'utf8'));

const lines = (rel) => readFileSync(`${ROOT}/${rel}`, 'utf8').split('\n').length;

const rows = BL.entries.map((e) => ({ file: e.file, ceiling: e.ceiling, actual: lines(e.file) }));
const slack = rows.map((r) => ({ ...r, slack: r.ceiling - r.actual }));
const slackSorted = [...slack].sort((a, b) => a.slack - b.slack);

console.log(JSON.stringify({
  limit: BL.limit,
  entries: BL.entries.length,
  allOver300: rows.every((r) => r.actual > 300),
  minActual: Math.min(...rows.map((r) => r.actual)),
  maxActual: Math.max(...rows.map((r) => r.actual)),
  zeroSlack: slack.filter((r) => r.slack === 0).length,
  slackTop10: slackSorted.slice(0, 10),
  slackBottom5: slackSorted.slice(-5),
}, null, 1));
