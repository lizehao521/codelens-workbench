// 轮 98 探针：backlog 三候选事实面核查
//   R84-C1 : ToolErrorKind 值数 / 枚举闸位置 / 第 11 值影响面
//   R83-C5 : 工作区非白名单脏文件（已跟踪 / 未跟踪）
//   R87-C3 : exec 相对路径 / cwd="" 被拒（权限侧）
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const out = [];

// --- R84-C1 ---
const ek = readFileSync('src/types/error-kind.ts', 'utf8');
const kinds = [...ek.matchAll(/^\s{2}([A-Z_]+):\s*'([a-z_]+)'/gm)].map((m) => m[2]);
out.push('R84-C1 ToolErrorKind 值数 = ' + kinds.length + ' -> ' + kinds.join(','));
out.push('R84-C1 文档宣称 LOCKED 10 值 = ' + /LOCKED 10-value enum/.test(ek));

// scope_violation 全仓出现面
function walk(dir, hits, needle) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p, hits, needle); continue; }
    if (!/\.(ts|tsx|mjs)$/.test(p)) continue;
    if (st.size > 900000) continue;
    let text;
    try { text = readFileSync(p, 'utf8'); } catch { continue; }
    text.split('\n').forEach((line, i) => {
      if (line.includes(needle)) hits.push(`${p}:${i + 1}: ${line.trim().slice(0, 150)}`);
    });
  }
}
const svProd = [];
walk('src', svProd, 'scope_violation');
out.push('scope_violation 生产命中 = ' + svProd.length);
out.push(svProd.join('\n'));
const svTest = [];
walk('tests', svTest, 'scope_violation');
out.push('scope_violation 测试命中 = ' + svTest.length);
out.push(svTest.join('\n'));

// 枚举闸：TOOL_ERROR_KIND 引用面
const tek = [];
walk('src', tek, 'TOOL_ERROR_KIND');
out.push('TOOL_ERROR_KIND 生产命中 = ' + tek.length);
out.push(tek.join('\n'));

// --- R83-C5 工作区 ---
try {
  const st = execSync('git status --porcelain', { encoding: 'utf8' });
  const lines = st.split('\n').filter(Boolean);
  const tracked = lines.filter((l) => !l.startsWith('??'));
  const untracked = lines.filter((l) => l.startsWith('??'));
  out.push('R83-C5 已跟踪脏文件 = ' + tracked.length);
  out.push(tracked.join('\n'));
  out.push('R83-C5 未跟踪条目 = ' + untracked.length);
} catch (e) {
  out.push('git status 失败: ' + e.message);
}

console.log(out.join('\n'));
