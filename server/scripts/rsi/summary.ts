/**
 * RSI 汇总报告打印
 */

import path from 'node:path';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { BASE, ROOT } from './config';
import type { SessionState, RsiOverview, JudgeRun, RsiRun, Attribution } from './types.js';

/**
 * GET JSON 请求
 */
async function getJSON(p: string): Promise<any> {
  return new Promise((resolve, reject) => {
    http.get(BASE + p, (res) => {
      let buf = '';
      res.on('data', (d) => (buf += d.toString()));
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch { reject(new Error('bad json: ' + buf.slice(0, 100))); }
      });
    }).on('error', reject);
  });
}

/**
 * 打印汇总报告
 */
export async function printSummary(sessionId: string | null, state: SessionState): Promise<void> {
  console.log(`\n\n═══════════════════════════════════════════════`);
  console.log(`  RSI 自迭代闭环汇总（session=${sessionId}）`);
  console.log(`═══════════════════════════════════════════════\n`);

  const ov = await getJSON(`/api/rsi/overview?session=${sessionId}`) as RsiOverview;

  // 真实通过率（harness 复算）
  if (state.evalBaseline) {
    console.log(`【真实通过率】判据重跑 public + hidden（不经 Judge/krsi）：`);
    console.log(`  g0   ${String(state.evalBaseline.passed).padStart(3)}/${state.evalBaseline.total}   ${state.evalBaseline.score.toFixed(3)}`);
    let prev = state.evalBaseline.score;
    for (const h of state.evalHistory) {
      const d = h.score - prev;
      console.log(
        `  g${h.round}   ${String(h.passed).padStart(3)}/${h.total}   ${h.score.toFixed(3)}   ` +
          `${d >= 0 ? '+' : ''}${d.toFixed(3)}`,
      );
      prev = h.score;
    }
    console.log('');
  }

  // judge_runs
  const judgeRuns = ov.judgeRuns ?? [];
  console.log(`【判决塔】${judgeRuns.length} 次 Judge 判决：`);
  for (const r of judgeRuns) {
    console.log(`  run#${r.id}  verdict=${r.verdict}  score=${(+r.score).toFixed(3)}  cov=${(+r.coverage).toFixed(3)}`);
  }

  // policy_rsi_runs（逐代）
  const rsiRuns = ov.rsiRuns ?? [];
  console.log(`\n【RSI 代际】${rsiRuns.length} 代 krsi 对账：`);
  for (const r of rsiRuns) {
    const reasons = JSON.parse(r.reasons_json || '[]');
    const prevGen = r.prev_generation ?? 0;
    const verdict = r.verdict;
    const reasonStr = reasons.length ? ` | ${reasons.map((x: string) => x.replace(/^R\d+:\s*/, '')).join('；').slice(0, 80)}` : '';
    console.log(`  g${prevGen}→g${r.generation}  ${verdict.padEnd(12)}  exit=${r.exit_code ?? '-'}${reasonStr}`);
  }

  // policy_injections（每代归因）
  const injections = ov.attributions ?? [];
  console.log(`\n【归因经验】${injections.length} 条 π 增量（policy_injections）：`);
  const byPolicy: Record<number, string[]> = {};
  for (const a of injections) {
    const v = +a.policy_version;
    (byPolicy[v] ||= []).push(a.lesson?.slice(0, 100) ?? '');
  }
  for (const v of Object.keys(byPolicy).map(Number).sort((a, b) => a - b)) {
    console.log(`  policy#${v}:`);
    for (const l of byPolicy[v]) console.log(`    · ${l}`);
  }

  console.log(
    `\n【基础设施噪声】请求 ${state.streamNoise.requests} 次 · 超时 ${state.streamNoise.timeouts} 次 · ` +
      `平均 ${state.streamNoise.requests ? Math.round(state.streamNoise.totalMs / state.streamNoise.requests) : 0}ms · ` +
      `最长 ${state.streamNoise.maxMs}ms（超时属环境问题，不得记作能力读数）`,
  );

  // Anchor 链
  console.log(`\n【Anchor 哈希链】`);
  const ledgerPath = path.join(ROOT, 'data', 'rsi', `${sessionId}-anchors.jsonl`);
  try {
    const content = readFileSync(ledgerPath, 'utf-8');
    const anchors = content.split('\n').filter((l) => l.trim()).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter((o) => o && o.type === 'anchor');
    if (anchors.length === 0) {
      console.log(`  ⚠ 没有 anchor 行（首次运行 / ledger 被清过）`);
    } else {
      let prev: string | null = null;
      for (const a of anchors) {
        const ok = a.prev_anchor_hash === prev;
        console.log(`  g${a.generation}  verdict=${a.verdict.padEnd(12)}  chain=${ok ? '✓' : '✗'}  hash=${a.anchor_hash.slice(0, 16)}…`);
        prev = a.anchor_hash;
      }
      console.log(`  ✓ 链头 = ${prev?.slice(0, 32)}…`);
    }
  } catch (e) {
    console.log(`  ⚠ ledger 读失败: ${(e as Error).message}`);
  }

  console.log(`\n看板: http://localhost:8080/rsi?session=${sessionId}`);
  console.log(`═══════════════════════════════════════════════\n`);
}
