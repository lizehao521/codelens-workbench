// 轮 89 · write-guard 的行数棘轮口径（只读）
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const baseline = JSON.parse(fs.readFileSync(path.join(repo, 'scripts', 'file-size-baseline.json'), 'utf8'));
const entries = baseline.entries ?? [];
const hits = entries.filter((e) => String(e.file).includes('write-guard'));
console.log('limit(增量上限) = ' + baseline.limit);
console.log('write-guard 棘轮条目 = ' + JSON.stringify(hits));
console.log('豁免条目总数 = ' + entries.length);

const lines = fs.readFileSync(path.join(repo, 'server/src/services/agent/write-guard.ts'), 'utf8').split('\n').length;
console.log('write-guard 当前物理行数 = ' + lines);
