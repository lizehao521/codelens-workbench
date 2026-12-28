/**
 * R118 诊断探针 3：行数棘轮闸的「扫描路径 vs 清单路径」口径对齐问题。
 *
 * 假设：check-file-size.mjs 的 scan() 以 ROOT 为基准产出 `server/src/...` 路径
 * （SCAN_ROOTS = ['server/src', ...]），因此清单条目也应是 `server/src/...`。
 * 若如此，defect-registrar.ts 不在清单 → 越线成立（R117 引入红，真实）。
 * 本探针实测：闸的 scan 输出里 defect-registrar.ts 的路径形态。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const gate = readFileSync(path.join(ROOT, 'scripts', 'check-file-size.mjs'), 'utf8');
const m = gate.match(/const SCAN_ROOTS = \[([^\]]*)\]/);
console.log(JSON.stringify({ scanRootsLine: m ? m[0] : null }, null, 2));
