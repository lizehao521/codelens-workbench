/**
 * propose-submit.ts — 直接提交预制的 RSI 评测套件提案
 *
 * 用法：
 *   npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing,regex_operations
 *   npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing
 *   npx tsx scripts/rsi/propose-submit.ts --list
 */

import { validateProposal, promoteProposal, type EvalProposal } from '../../src/services/eval/propose.js';
import { allSuites } from '../../src/services/eval/suites.js';
import { PROPOSALS } from './propose-candidates.js';
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const SANDBOX_ROOT = path.join(ROOT, 'server', 'workspace');

// 辅助函数：创建时间对象（用于预期值，GMT+8 时区）
function timeObj(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0) {
  return { year, month, day, hour, minute, second, ms };
}

async function main() {
  const args = process.argv.slice(2);
  const argMap: Record<string, string> = {};
  for (const a of args) {
    const eq = a.indexOf('=');
    if (eq > 0) argMap[a.slice(0, eq)] = a.slice(eq + 1);
    else argMap[a] = 'true';
  }

  if (argMap['--list'] || argMap['--l'] || argMap['list'] || argMap['l']) {
    console.log('可用提案：');
    for (const [id, p] of Object.entries(PROPOSALS)) {
      console.log(`  ${id}: ${p.title}`);
    }
    return;
  }

  const proposalArg = argMap['--proposals'] || argMap['--p'] || argMap['proposals'] || argMap['p'];
  if (!proposalArg) {
    console.error('用法: npx tsx scripts/rsi/propose-submit.ts --proposals=relative_time_parsing,regex_operations');
    process.exit(1);
  }

  const proposalIds = proposalArg.split(',').map(s => s.trim()).filter(Boolean);
  for (const id of proposalIds) {
    const proposal = PROPOSALS[id];
    if (!proposal) {
      console.error(`未知提案: ${id}`);
      continue;
    }
    console.log(`\n提交提案: ${id} — ${proposal.title}`);
    try {
      await validateProposal(proposal);
      await promoteProposal(proposal);
      console.log(`  ✓ 已提交并通过验证`);
    } catch (e: any) {
      console.error(`  ✗ 提交失败: ${e.message}`);
    }
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
