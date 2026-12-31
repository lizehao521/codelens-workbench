// R133-C1 红：9 个文件同进程（singleFork）顺序执行。
const path = require('node:path');
const s = path.resolve(__dirname, '..', 'server');
const files = [
  'tests/tool-test-run-project-root.test.ts',
  'tests/self-upgrade/fs-list-recursive-depth-silent-truncate.test.ts',
  'tests/agent-loop-e2e.test.ts',
  'tests/closure-drill.test.ts',
  'src/services/agent/write-occupancy.e2e.test.ts',
  'src/services/agent/write-occupancy.test.ts',
  'src/services/agent/write-occupancy-executor.test.ts',
  'tests/self-upgrade/glob-doublestar-zero-depth.test.ts',
  'tests/bridge-selftest.test.ts',
  'tests/self-upgrade/fs-replace-empty-oldtext.test.ts',
  'tests/fs-read-default-doc.test.ts',
];
process.stdout.write(JSON.stringify({ cwd: s, args: ['node_modules/vitest/vitest.mjs', 'run', '--reporter=default', ...files] }));
