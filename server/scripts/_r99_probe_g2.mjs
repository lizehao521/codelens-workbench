// 轮 99 探针：R99-G2 影响面 —— CRLF 假说在 gate 判定里的具体表现 + 修法验证
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const p = path.join(ROOT, 'docs/review/d2/v2.88.7.md');
const raw = readFileSync(p, 'utf8');

// 现状：检查器逐字 readFileSync + split('\n')，行尾 \r 保留
const lines = raw.split('\n');
const heading = lines.find((l) => /^#{2,3}\s/.test(l));
console.log('raw heading=' + JSON.stringify(heading));
console.log('raw regex ok=' + /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.test(heading));

// 修法 A：读入处归一换行（normalize）—— 在 checker 侧
const norm = raw.replace(/\r\n/g, '\n');
const nLines = norm.split('\n');
const nHeading = nLines.find((l) => /^#{2,3}\s/.test(l));
console.log('normalized heading=' + JSON.stringify(nHeading));
console.log('normalized regex ok=' + /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.test(nHeading));

// 修法 B：正则加 \r? —— 在 checker 侧
console.log('crlf-tolerant regex ok=' + /^#{2,3}\s*(?:\d+[.、]\s*)?(.+?)\r?$/.test(heading));

// 判据塔读入是否也受影响（同族闸）
const gate = readFileSync(path.join(ROOT, 'scripts/check-review-independence.mjs'), 'utf8');
console.log('checker has normalize=' + /replace\(\/\\r\\n\/g/.test(gate));
console.log('checker read sites=' + (gate.match(/read\(/g) ?? []).length);
