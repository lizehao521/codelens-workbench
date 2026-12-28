// 轮 99 探针：R99-G1 可修性核查 —— D6 缺 tag 的 26 条是否「数据真漂移」还是「本地浅历史」
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (args) => {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim() };
  } catch (e) {
    return { ok: false, out: String(e.message).split('\n')[0] };
  }
};

// 本地仓库深度（浅克隆？）
console.log('revCount=' + git(['rev-list', '--count', 'HEAD']).out);
console.log('shallow=' + git(['rev-parse', '--is-shallow-repository']).out);
// 第一个提交（根）
console.log('firstCommit=' + git(['log', '--oneline', '--reverse']).out.split('\n')[0]);

// 抽查一条缺 tag 的缺陷：它的 fixed_in 是否指向一个「真存在过但本地没有」的版本
const probe = ['v2.80.1', 'v2.86.1', 'v2.86.7'];
for (const t of probe) {
  const r = git(['rev-parse', '--verify', '--quiet', `refs/tags/${t}`]);
  console.log(`tag ${t}: exists=${r.ok}`);
}

// CHANGELOG 里是否记录了这些版本段
import { readFileSync } from 'node:fs';
const cl = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const versions = [...cl.matchAll(/^##\s*\[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1]);
console.log('changelogVersions=' + versions.length + ' -> ' + versions.join(','));
console.log('has2.80.1=' + versions.includes('2.80.1') + ' has2.86.1=' + versions.includes('2.86.1'));
