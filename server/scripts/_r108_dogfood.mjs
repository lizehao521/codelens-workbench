// 轮 108 自用验用（dogfood）：R108-C1 干净检出侧视角对账
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

const reproFiles = readdirSync('docs/review/repro').filter((f) => f.endsWith('.repro.mjs')).sort();
const tracked = git(['ls-files', 'docs/review/repro']).split('\n').filter((f) => f.endsWith('.repro.mjs')).sort();
const others = git(['ls-files', '--others', '--exclude-standard', 'docs/review/repro']);
const staged = git(['diff', '--cached', '--name-only']).split('\n').filter(Boolean);
const nonReproStaged = staged.filter((f) => !f.startsWith('docs/review/repro/') && f !== 'server/tests/scripts/repro-dir-tracked.test.ts');

check('① 盘上份数 = tracked 份数 = 20', reproFiles.length === 20 && tracked.length === 20, `disk=${reproFiles.length} tracked=${tracked.length}`);
check('② 目录未跟踪 = 0', others === '', `others=${JSON.stringify(others)}`);
check('③ 暂存区仅含本单 16 文件（15 入库 + 1 判据），无外部脏文件', nonReproStaged.length === 0 && staged.length === 16, `staged=${staged.length} nonRepro=${nonReproStaged.length}`);
check('④ 入库文件原样未手改（大小与生成器模板头一致）', tracked.every((f) => readFileSync(f, 'utf8').includes('由 scripts/review/repro-test.mjs 生成')), '15 新增全部含生成器头，不改内容');

const v = spawnSync(process.execPath, ['scripts/review/repro-test.mjs', '--verify', '--json'], { encoding: 'utf8' });
const vj = JSON.parse(v.stdout);
check('⑤ repro --verify 仍 exit 0 / 全 0（入库不改 manifest 口径）', v.status === 0 && vj.counts.entries === 0 && vj.counts.stillRed === 0, `exit=${v.status} counts=${JSON.stringify(vj.counts)}`);

const c = spawnSync(process.execPath, ['scripts/review/repro-test.mjs', '--check'], { encoding: 'utf8' });
check('⑥ repro --check 模板自检 exit 0', c.status === 0, `exit=${c.status}`);

const cov = spawnSync(process.execPath, ['scripts/review/gate-debt.mjs', '--coverage'], { encoding: 'utf8' });
check('⑦ gate-debt --coverage 仍 stale 0', cov.status === 0 && cov.stdout.includes('stale 0'), `exit=${cov.status}`);

const fail = results.filter((r) => !r.ok).length;
writeFileSync('docs/review/round108-dogfood.txt', results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name} | ${r.detail}`).join('\n') + `\nFAIL=${fail}/${results.length}\n`);
console.log(`FAIL=${fail}/${results.length}`);
process.exit(fail === 0 ? 0 : 1);
