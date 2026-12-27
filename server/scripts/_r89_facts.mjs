// 轮 89 · 择优事实探针（纯读，不改仓库）
// 用途：① 验证 R82-C3 的「需权限侧」阻塞是否可解除；② 统计 R85-C2 的桩面；③ 复核 R87-C2 / R83-C2 事实。
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(repo, p));

const out = [];

// ① R82-C3：账本通道是否已存在（agent-feedback 是 server/scripts 下的库）
const fb = 'server/scripts/lib/agent-feedback.ts';
out.push('[R82-C3] ' + fb + ' exists=' + exists(fb));
if (exists(fb)) {
  const s = read(fb);
  out.push('[R82-C3] 有 appendRejection 导出 = ' + /export function appendRejection/.test(s));
  out.push('[R82-C3] 有 RSI_FEEDBACK_FILE 环境覆盖 = ' + /RSI_FEEDBACK_FILE/.test(s));
}

// ② R82-C3：生产侧写闸是否已在写「越界拒绝」这件事？
const wg = read('server/src/services/agent/write-guard.ts');
out.push('[R82-C3] write-guard 是否 import agent-feedback = ' + /agent-feedback/.test(wg));
out.push('[R82-C3] write-guard 是否含 IO 写账 = ' + /appendFile|writeFile/.test(wg));
out.push('[R82-C3] write-guard 顶部声明无 IO = ' + /无 IO/.test(wg));

const callers = [
  'server/src/tools/builtin/fs-write.tool.ts',
  'server/src/tools/builtin/tool-forge-shared.ts',
  'server/src/services/tools/write-intent.ts',
];
for (const c of callers) {
  const s = read(c);
  out.push('[R82-C3] caller ' + c + ' writeScopeFor 出现 ' + (s.match(/writeScopeFor/g) ?? []).length + ' 次');
}

// ③ R85-C2：桩面统计
const testsDir = path.join(repo, 'server', 'tests');
const allTests = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.test.ts')) allTests.push(p);
  }
})(testsDir);

let stubTotal = 0;
let stubWithMapping = 0;
let stubNoErrorKind = 0;
for (const f of allTests) {
  const s = fs.readFileSync(f, 'utf8');
  if (!/markFinished/.test(s)) continue;
  stubTotal++;
  if (/error_kind\s*=/.test(s)) stubWithMapping++;
  if (!/error_kind/.test(s)) stubNoErrorKind++;
}
out.push('[R85-C2] 含 markFinished 的测试文件数 = ' + stubTotal);
out.push('[R85-C2] 其中做了 error_kind 映射的文件数 = ' + stubWithMapping);
out.push('[R85-C2] 其中完全没有 error_kind 字样的文件数 = ' + stubNoErrorKind);

// ④ R87-C2 复核：README 里的键数标注
const readme = read('README.md');
const readmeLines = readme.split('\n');
let keyCountLine = -1;
for (let i = 0; i < readmeLines.length; i++) {
  if (readmeLines[i].includes('\u952e\u6570')) { keyCountLine = i + 1; break; }
}
out.push('[R87-C2] README 键数行号 = ' + keyCountLine);

// ⑤ R83-C2 复核
const debris = 'server/scratch/debris-runtime.ts.orig';
out.push('[R83-C2] debris 文件存在 = ' + exists(debris));
if (exists(debris)) {
  const s = read(debris);
  out.push('[R83-C2] openRouterApiKey 命中 = ' + (s.match(/openRouterApiKey/g) ?? []).length);
}

// ⑥ R84-C1：LOCKED 枚举值数
const ek = read('server/src/types/error-kind.ts');
const vals = [...ek.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
out.push('[R84-C1] error-kind.ts 字面量值 = ' + JSON.stringify([...new Set(vals)]));

console.log(out.join('\n'));
