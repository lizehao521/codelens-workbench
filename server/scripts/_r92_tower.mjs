import { runTower } from '../src/services/judge/judge.tower.ts';
import { DEFAULT_L0_THRESHOLDS } from '../src/services/judge/criteria.ts';
import { DEFAULT_LAYER_PROFILES } from '../src/services/judge/types.ts';

const evidence = {
  sessionId: 'r92',
  finishReason: 'stop',
  iteration: 4,
  tokenBudget: 200_000,
  usage: { promptTokens: 40_000, completionTokens: 12_000 },
  toolCalls: [
    { status: 'success', display_name: '读取文件' },
    { status: 'success', display_name: '写入文件' },
    { status: 'success', display_name: '运行测试' },
  ],
  approvals: [{ status: 'decided', decision: 'allow_once' }],
  circuitOpened: false,
};

const out = runTower({
  thresholds: DEFAULT_L0_THRESHOLDS,
  evidence,
  semanticEvidence: null,
  profiles: DEFAULT_LAYER_PROFILES,
});

console.log(JSON.stringify({
  verdict: out.summary.verdict,
  coverage: out.summary.coverage,
  executed: out.summary.executed,
  total: out.summary.total,
  towerCoverage: out.summary.towerCoverage,
  layerCoverage: out.summary.layerCoverage,
  l0Trusted: out.l0Trusted,
  canary: out.canary.verdict,
  l0: out.l0.map((v) => ({ c: v.criterion, s: v.status })),
  l2: { c: out.l2.criterion, s: out.l2.status },
  l3: { c: out.l3.criterion, s: out.l3.status },
  reasons: out.summary.reasons,
}, null, 1));
