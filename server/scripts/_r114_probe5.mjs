/**
 * 轮 114 诊断探针 5：vitest 环境下 ② 仍红的差异定位。
 * 关键：CODEGENS_DEFECT_BACKLOG 是模块加载期读的常量 —— vitest 里模块已被其它测试先加载过？
 * 这里复刻「先 import 再设 env」的顺序，看 BACKLOG_PATH 是否取到临时路径。
 */
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// 故意先 import（env 还没设）——复刻 vitest 里测试文件的 import 顺序
const { scanRunForDefects, writeToBacklog, promoteAgentActionable } =
  await import('../src/services/rsi/defect-registrar.ts');

const dir = mkdtempSync(path.join(tmpdir(), 'r114-probe5-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');

// env 在模块加载之后才设
process.env.CODELENS_DEFECT_BACKLOG = backlog;

const runState = {
  errors: [{ code: 'U', kind: 'error', message: 'boom', at: 1 }],
  degradedSlots: [], tools: [], startedAt: 1,
};
const { defects } = scanRunForDefects(runState);
const written = writeToBacklog(defects, backlog);
const promoted = promoteAgentActionable(backlog);

console.log(JSON.stringify({
  written: written.length,
  promoted,
  status: JSON.parse(readFileSync(backlog, 'utf8')).entries[0]?.status ?? '(none)',
  exists: existsSync(backlog),
}, null, 1));
