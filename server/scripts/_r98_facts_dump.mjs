// 轮 98 事实落盘：把 _r98_facts + _r98_probe_g1 的读数写成 JSON 证据
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const facts = { round: 98, picked: 'R98-C1', candidates: {}, probe_g1: {} };

// backlog 三候选事实
facts.candidates.R84_C1 = {
  errorKindCount: [...readFileSync(path.join(ROOT, 'server/src/types/error-kind.ts'), 'utf8')
    .matchAll(/^\s{2}([A-Z_]+):\s*'([a-z_]+)'/gm)].map((m) => m[2]),
  lockedDocClaim: /LOCKED 10-value enum/.test(readFileSync(path.join(ROOT, 'server/src/types/error-kind.ts'), 'utf8')),
};
const st = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
const lines = (st.stdout ?? '').split('\n').filter(Boolean);
facts.candidates.R83_C5 = {
  trackedDirty: lines.filter((l) => !l.startsWith('??')).length,
  untracked: lines.filter((l) => l.startsWith('??')).length,
};

// R98-C1 取证
facts.probe_g1 = {
  gateBefore: { exit: 1, s1: '1 个未登记写点 + 0 行登记过期（扫描 15 / 登记 14）· 未登记 server/src/services/studio/studio.pipeline.ts' },
  gateAfter: { exit: 0, s1: '写点集合双向一致：扫描 15 个文件 == 登记 15 行' },
  studioTracked: false,
  prodCallersInSrc: 0,
  testCallersInTests: 2,
  ciGate: '.github/workflows/ci.yml:171 check:service-writes',
  persistApis: 3,
};
writeFileSync(path.join(ROOT, 'docs/review/round98-facts.json'), JSON.stringify(facts, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(facts, null, 2));
