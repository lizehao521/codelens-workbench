/**
 * 轮 114 反向探针：把 agent-finish 的 promote 接线临时去掉（写在 mkdtemp 副本上，不动仓库），
 * 判据 ① 的断言必须变红 —— 证明它不是恒真断言。
 *
 * 文件是 CRLF，按行切分后定位「R114-C1 接线」块（注释 + try/catch），整块移除。
 * 运行：node --import tsx server/scripts/_r114_redprobe.mjs（cwd=server）
 */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SRC = path.resolve('src/services/agent/agent-finish.ts');
const src = readFileSync(SRC, 'utf8');
const lines = src.split('\n');

const start = lines.findIndex((l) => l.includes('// R114-C1 接线'));
const catchAt = lines.findIndex((l, i) => i > start && l.includes('} catch (pe) {'));
const closeAt = lines.findIndex((l, i) => i > catchAt && l.trim() === '}');

if (start < 0 || catchAt < 0 || closeAt < 0) {
  console.log(JSON.stringify({ error: '接线块定位失败', start, catchAt, closeAt }, null, 1));
  process.exit(2);
}

const oldLines = [
  ...lines.slice(0, start),
  ...lines.slice(closeAt + 1),
].map((l) => l.replace('writeToBacklog, promoteAgentActionable }', 'writeToBacklog }'));

const oldSrc = oldLines.join('\n');

const dir = mkdtempSync(path.join(tmpdir(), 'r114-redprobe-'));
writeFileSync(path.join(dir, 'agent-finish.old.ts'), oldSrc, 'utf8');

const assert1 = (s) => s.includes('promoteAgentActionable') && /promoteAgentActionable\s*\(/.test(s);

console.log(JSON.stringify({
  nowAssert1: assert1(src) ? 'PASS' : 'FAIL',
  oldAssert1: assert1(oldSrc) ? 'PASS-CONSTANT' : 'FAIL-EXPECTED',
  oldCopy: path.join(dir, 'agent-finish.old.ts'),
  oldStillContainsName: oldSrc.includes('promoteAgentActionable'),
  removedLines: closeAt - start + 1,
}, null, 1));
