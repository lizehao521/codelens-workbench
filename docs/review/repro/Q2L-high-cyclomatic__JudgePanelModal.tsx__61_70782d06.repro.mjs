#!/usr/bin/env node
// 由 scripts/review/repro-test.mjs 生成（轮 55 · R55-C1 · finding → 复现判据）—— 不要手改，重跑生成器刷新。
// 口径：先红后绿 —— 现在应当 RED（finding 仍在）；修复后转 GREEN。
// 退出码：0 = GREEN（复现不成立）/ 1 = RED（复现成立）/ 2 = 环境错误。
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SPEC = {
  "schema": "codelens-repro/v1",
  "rule": "Q2L-high-cyclomatic",
  "severity": "P2",
  "file": "client/src/components/kernel/JudgePanelModal.tsx",
  "line": 61,
  "symbol": "JudgePanelModal",
  "evidence": "cyclomatic=23 lines=66 depth=0",
  "kind": "metric",
  "metric": {
    "name": "cyclomatic",
    "thresholdKey": "HIGH_CYCLOMATIC",
    "threshold": 16,
    "op": "<"
  },
  "claim": "Q2L-high-cyclomatic @ client/src/components/kernel/JudgePanelModal.tsx:61（JudgePanelModal）：cyclomatic 必须 < 16（现在 ≥ 阈值 = 复现成立）"
};

function findRepoRoot(start) {
  let dir = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'scripts', 'review', 'lib', 'repro-spec.mjs'))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

const root = process.env.CODELENS_REPO_ROOT || findRepoRoot(dirname(fileURLToPath(import.meta.url)));
if (!root) {
  console.error('[repro] 找不到仓库根（scripts/review/lib/repro-spec.mjs）；可用 CODELENS_REPO_ROOT 指定');
  process.exit(2);
}
const mod = await import(pathToFileURL(join(root, 'scripts', 'review', 'lib', 'repro-spec.mjs')).href);
const r = mod.runReproSpec(SPEC, { root });
const where = SPEC.rule + ' @ ' + SPEC.file + ':' + SPEC.line;
if (r.ok) {
  console.log('[GREEN] ' + where + ' —— 复现不成立（finding 已消失）｜' + r.detail);
  process.exit(0);
}
console.error('[RED] ' + where + ' —— ' + r.detail);
process.exit(1);
