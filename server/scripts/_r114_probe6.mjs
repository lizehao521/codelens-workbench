/** 轮 114 探针 6：agent-finish 接线块的字节形态（只读）。 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const src = readFileSync(path.resolve('src/services/agent/agent-finish.ts'), 'utf8');
const i = src.indexOf('// R114-C1 接线');
const lines = src.split('\n');
const startLine = src.slice(0, i).split('\n').length;
const slice = lines.slice(startLine - 1, startLine + 16).map((l, k) => `${startLine + k}: ${JSON.stringify(l)}`);
console.log(JSON.stringify({
  crlf: src.includes('\r\n'),
  indexOfR114: i,
  catchIndex: src.indexOf('} catch (pe) {', i),
  closeIndex: src.indexOf('}\n', src.indexOf('} catch (pe) {', i)),
  lines: slice,
}, null, 1));
