// 轮 98 探针 2：check-service-writes S1 红灯取证
//   - studio.pipeline.ts 是否 git 跟踪（未入库 = 工作区文件）
//   - 该写点是否在生产有调用方（未接线 = 死代码）
//   - 闸门是否在 CI 门禁里（影响面）
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = 'C:/Users/Admin/Desktop/codelens-workbench';
const out = [];

// 1. git 跟踪状态
try {
  execSync('git ls-files --error-unmatch server/src/services/studio/studio.pipeline.ts', { cwd: ROOT, stdio: 'pipe' });
  out.push('[R98-G1] studio.pipeline.ts git 跟踪 = true');
} catch {
  out.push('[R98-G1] studio.pipeline.ts git 跟踪 = false（未入库）');
}
try {
  const st = execSync('git status --short --untracked-files=all -- server/src/services/studio', { cwd: ROOT, encoding: 'utf8' });
  out.push('[R98-G1] 目录状态:\n' + st.trim());
} catch (e) { out.push('[R98-G1] status 失败 ' + e.message); }

// 2. 生产调用方（services/studio 被谁 import）
function walk(dir, hits, needle) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p, hits, needle); continue; }
    if (!/\.(ts|tsx|mjs)$/.test(p)) continue;
    if (st.size > 900000) continue;
    let t; try { t = readFileSync(p, 'utf8'); } catch { continue; }
    t.split('\n').forEach((l, i) => { if (l.includes(needle)) hits.push(`${p}:${i + 1}: ${l.trim().slice(0, 140)}`); });
  }
}
const hits = [];
walk(join(ROOT, 'server', 'src'), hits, 'services/studio');
out.push('[R98-G1] server/src 内 services/studio 命中 = ' + hits.length);
out.push(hits.join('\n') || '(无)');
const hitsTests = [];
walk(join(ROOT, 'server', 'tests'), hitsTests, 'services/studio');
out.push('[R98-G1] server/tests 内 services/studio 命中 = ' + hitsTests.length);
out.push(hitsTests.join('\n') || '(无)');

// 3. 写 API 命中（闸的 PERSIST 正则）
const PERSIST = /\b(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|rmSync|renameSync|mkdirSync|copyFileSync)\(/g;
const pl = readFileSync(join(ROOT, 'server/src/services/studio/studio.pipeline.ts'), 'utf8');
const m = pl.match(PERSIST) ?? [];
out.push('[R98-G1] studio.pipeline.ts 持久化写 API 命中数 = ' + m.length + ' -> ' + m.join(' , '));
out.push('[R98-G1] 文件行数 = ' + pl.split('\n').length);
out.push('[R98-G1] 文件字节 = ' + Buffer.byteLength(pl, 'utf8'));

// 4. 闸门是否在 CI
try {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  out.push('[R98-G1] ci.yml 含 check:service-writes = ' + ci.includes('check:service-writes'));
} catch (e) { out.push('[R98-G1] ci.yml 读失败 ' + e.message); }

// 5. 登记表现状
const reg = JSON.parse(readFileSync(join(ROOT, 'docs/agent/service-write-points.json'), 'utf8'));
out.push('[R98-G1] 登记表 entries = ' + reg.entries.length + ' · _baseline = ' + JSON.stringify(reg._baseline));
out.push('[R98-G1] 登记表已含 studio = ' + reg.entries.some((e) => String(e.file).includes('studio')));

// 6. 是否有 studio 相关测试
out.push('[R98-G1] server/tests/studio 存在 = ' + existsSync(join(ROOT, 'server/tests/studio')));
try {
  const st2 = execSync('git status --short --untracked-files=all -- server/tests/studio', { cwd: ROOT, encoding: 'utf8' });
  out.push('[R98-G1] tests/studio 状态:\n' + (st2.trim() || '(空)'));
} catch { /* noop */ }

console.log(out.join('\n'));
