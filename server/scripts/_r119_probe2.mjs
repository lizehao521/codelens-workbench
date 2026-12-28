/**
 * R119 探针 2：孤儿闸是否通过「间接接线」被跑到。
 *
 * 候选间接入口：
 *   - server/vitest.ci-guards.config.ts（npm run test:ci-guards，CI 里的 test:ci-guards 作业）
 *   - server/tests/** 里的测试是否 spawn 这些闸
 *   - npm run test:acceptance 的组合串
 *   - .github/workflows/*.yml 中 npm run 的间接调用
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const exists = (p) => existsSync(join(ROOT, p));

const orphans = [
  'check-change-forms',
  'check-defects',
  'check-doc-figures',
  'check-doc-refs',
  'check-ledger',
  'check-manual-drift',
  'check-review-independence',
  'check-self-upgrade-staged',
  'check-service-writes',
  'check-value',
];

const files = [];
const walk = (rel) => {
  if (!exists(rel)) return;
  for (const e of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', 'coverage'].includes(e.name)) walk(r);
    } else if (/\.(ts|tsx|mjs|cjs|yml|yaml|json)$/.test(e.name)) {
      files.push(r);
    }
  }
};
walk('server/tests');
walk('server');
walk('.github/workflows');
walk('scripts');

console.log('== 间接接线探针 ==');
for (const o of orphans) {
  const hits = files.filter((f) => {
    if (f.includes('_r119_')) return false;
    try {
      return read(f).includes(o);
    } catch {
      return false;
    }
  });
  const byKind = hits.map((f) => f.split('/').slice(0, 2).join('/'));
  console.log(`${o} | refs=${hits.length} | ${[...new Set(byKind)].join(' , ') || '（无引用）'}`);
}

if (exists('server/vitest.ci-guards.config.ts')) {
  console.log('\n-- vitest.ci-guards.config.ts 摘录 --');
  console.log(read('server/vitest.ci-guards.config.ts'));
}
