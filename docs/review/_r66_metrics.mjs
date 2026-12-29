/**
 * R66 对账探针：按 scripts/review/lib/ast.mjs 同口径给出函数级指标 + import 方向 + 行数。
 * 用法：node docs/review/_r66_metrics.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypeScript, buildFileContext, computeMetrics, functionName } from '../../scripts/review/lib/ast.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const ts = loadTypeScript(ROOT);

const files = [
  'server/src/services/tx/checkpoint.service.ts',
  'server/src/services/tx/checkpoint-capture.ts',
  'server/src/services/tx/checkpoint-util.ts',
  'server/src/services/model-sync/model-sync.service.ts',
  'server/src/services/model-sync/model-sync-parse.ts',
  'server/src/services/agent/agent-loop.service.ts',
  'server/src/services/agent/call-resolver.ts',
  'server/src/services/agent/call-resolver-stages.ts',
  'server/src/services/agent/call-resolver-gateway.ts',
  'server/src/services/agent/native-channel.ts',
  'server/src/services/agent/react-channel.ts',
  'server/src/services/fullstack-adapt/adapt-merge.service.ts',
  'server/src/services/governance/heldout-service.ts',
  'server/src/tools/builtin/agent-verify.tool.ts',
  'server/src/tools/builtin/agent-verify-outcome.ts',
  'server/src/tools/builtin/fs-list.tool.ts',
  'server/src/tools/builtin/http-request.tool.ts',
  'server/src/tools/builtin/http-request.outcome.ts',
  'server/src/tools/builtin/sandbox-walk.ts',
  'server/src/tools/builtin/tool-forge.tool.ts',
  'server/src/tools/builtin/tool-forge-ops.ts',
  'server/src/tools/builtin/tool-forge-spec.ts',
  'client/src/components/settings/DataZone.tsx',
  'client/src/stores/serverSessionStore.ts',
];

const named = [
  'capture', 'restore', 'captureAfter', 'walk', 'pushDirOrSkip',
  'deleteCreatedFiles', 'restoreManifestEntries', 'buildFileFilter',
  'buildAfterDiffForEntry', 'buildCreatedDiff', 'insertCreateOnlyRow', 'isBinaryOrLarge', 'renderEntryDiff',
  'fetchOnce', 'attemptFetchWithRetries', 'attemptFetch', 'probeProviderModels', 'probeViaModelsEndpoint',
  'runLoop', 'resolveThinkingLevel', 'runPreludeSlots', 'buildLoopState', 'emitMeta', 'runTurnLoop', 'prepareTurn', 'adaptThinkingDowngrade', 'dispatchTurn',
  'resolve',
  'runNativeTurn', 'normalizeNativeFinishReason', 'appendNativeToolCalls', 'finalizeNativeTurn',
  'runReactTurn', 'buildReactMessages', 'streamReactTurn', 'buildReactTurnResult',
  'merge', 'requireMergeablePlan', 'isConfirmationExpired', 'captureMergeCheckpoint', 'writeMergeEntries', 'verifyMergeEntries', 'rollbackFailedMerge',
  'evaluateInner', 'resolveTasks', 'collectProbeRuns', 'keysetReason', 'decideVerdict', 'isFiniteNumber',
  'handler', 'invalidPackage', 'packageNotFound', 'packageJsonInvalid', 'noVerifyPlan', 'selectVerifyEntries', 'buildVerifyOutcome',
  'statOrNull', 'registerListEntry', 'scanOneDirectory',
  'walkFiles', 'walkDir', 'yieldSymlinkEntry', 'yieldRegularFile', 'relToSandbox',
  'DataZone', 'LocalDataSection',
  'loadList', 'selectSession', 'createOnServer', 'removeOnServer', 'renameOnServer', 'refreshDetail', 'reconcileAfterRun',
];

for (const rel of files) {
  const abs = `${ROOT}/${rel}`;
  if (!fs.existsSync(abs)) {
    console.log(`MISSING ${rel}`);
    continue;
  }
  const code = fs.readFileSync(abs, 'utf8');
  const lineCount = code.split('\n').length - (code.endsWith('\n') ? 1 : 0);
  const ctx = buildFileContext(abs, rel, code, ts);
  const cache = new Map();
  const getM = (fn) => {
    if (!cache.has(fn)) cache.set(fn, computeMetrics(fn, ts));
    return cache.get(fn);
  };
  const imports = [];
  for (const st of ctx.sf.statements) {
    if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
      const typeOnly = st.importClause?.isTypeOnly ? 'type ' : '';
      imports.push(`${typeOnly}${st.moduleSpecifier.text}`);
    }
  }
  console.log(`\n=== ${rel} (${lineCount} lines) ===`);
  console.log(`imports: ${imports.join(' | ')}`);
  const rows = [];
  for (const fn of ctx.functions) {
    const m = getM(fn);
    const name = functionName(fn, ts);
    if (named.includes(name) || m.cyclomatic >= 10 || m.lineCount >= 35 || m.maxDepth >= 4) {
      rows.push(`  L${m.startLine}-${m.endLine} ${name} cyc=${m.cyclomatic} depth=${m.maxDepth} lines=${m.lineCount} params=${m.paramCount} await=${m.awaitCount}/${m.awaitInLoop}`);
    }
  }
  rows.sort((a, b) => Number(a.split('L')[1].split('-')[0]) - Number(b.split('L')[1].split('-')[0]));
  console.log(rows.join('\n') || '  (no notable fn)');
  // 空 catch / `!` 断言 / 行长度
  const emptyCatch = [];
  for (let i = 0; i < ctx.lines.length; i++) {
    if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(ctx.lines[i])) emptyCatch.push(i + 1);
  }
  const nonNull = (code.match(/[A-Za-z0-9_\)\]]!(?!=)/g) || []).length;
  const longLines = ctx.lines.map((l, i) => [i + 1, l.length]).filter((x) => x[1] > 220);
  console.log(`  emptyCatchLines=[${emptyCatch.join(',')}] bangApprox=${nonNull} longLines=${longLines.length ? JSON.stringify(longLines) : '0'}`);
}
