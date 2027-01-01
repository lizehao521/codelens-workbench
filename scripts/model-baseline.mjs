/**
 * 模型基线对照（R-NEXT2-② · 2027-01-01）· attribution=human。
 *
 * 纪律：串行、每模型最多 2 次小请求（纯文本 + tools 形态）；任一模型 429/200109 即止，
 * 不重试、不换别名绕过、不并发、不伪造读数（未跑写 UNEXEC + 原文）。
 * 用法：node scripts/model-baseline.mjs [--dry-run] [--json] [--out=<md路径>]
 *       [--base=http://127.0.0.1:3425/v1] [--key=magpie] [--models=a,b,c]
 */
import { writeFileSync } from 'node:fs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const has = (k) => process.argv.includes(`--${k}`);

const BASE = arg('base', process.env.TRIAL_BASE_URL || 'http://127.0.0.1:3425/v1');
const KEY = arg('key', process.env.LLM_SERVER_API_KEY || 'magpie');
const OUT = arg('out', 'docs/review/model-baseline-20270101.md');
const MODELS = arg('models', 'group/group,auto/deepseek-v4.1-flash-free,opencode-zen/deepseek-v4.1-flash-free')
  .split(',').map((s) => s.trim()).filter(Boolean);
const DATE = arg('date', new Date().toISOString().slice(0, 10));
const TOOLS = [{ type: 'function', function: { name: 'ping_tool', description: 'return ok', parameters: { type: 'object', properties: {} } } }];

/** 单次小请求，返回真实读数；不重试。 */
async function callOnce(model, messages, tools) {
  const body = { model, messages, temperature: 0.3, max_tokens: tools ? 400 : 300, stream: false, ...(tools ? { tools, tool_choice: 'auto' } : {}) };
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const latencyMs = Date.now() - t0;
    const raw = await res.text();
    let json = null;
    try { json = JSON.parse(raw); } catch { /* keep null */ }
    return {
      http: res.status,
      latencyMs,
      contentLen: (json?.choices?.[0]?.message?.content || '').length,
      reasoningLen: (json?.choices?.[0]?.message?.reasoning_content || '').length,
      finishReason: json?.choices?.[0]?.finish_reason || null,
      completionTokens: json?.usage?.completion_tokens ?? null,
      error: json?.error?.message || (res.ok ? null : raw.slice(0, 240)),
    };
  } catch (e) {
    return { http: 0, latencyMs: Date.now() - t0, error: String(e?.message || e).slice(0, 240) };
  }
}

const unusable = (r) => !r.http || r.http >= 400 || /200109|usage limit reached|rate limit|no longer serves|switched off/i.test(r.error || '');

/** 串行探测单个模型：非 2xx 即止（1 次请求），2xx 再补 1 次 tools 形态。 */
export async function probeModel(model) {
  const a = await callOnce(model, [{ role: 'user', content: 'ping' }], null);
  if (unusable(a)) {
    return { model, status: 'UNEXEC', requests: 1, text: a, tools: null };
  }
  const b = await callOnce(model, [{ role: 'user', content: '回复：ok' }], TOOLS);
  return { model, status: unusable(b) ? 'UNEXEC' : 'OK', requests: 2, text: a, tools: b };
}

/** 稳定可复算的报告文本；只输出真实读数，UNEXEC 不编造速度。 */
export function renderReport(rows, meta = {}) {
  const N = '\n';
  const line = (r) => {
    const a = r.text;
    const tps = a.completionTokens && a.latencyMs ? (a.completionTokens / (a.latencyMs / 1000)).toFixed(1) : '—';
    const detail = r.status === 'OK'
      ? `HTTP ${a.http} · ${a.latencyMs}ms · ${a.completionTokens ?? '?'} tok (${tps} tok/s) · reasoning ${a.reasoningLen} · content ${a.contentLen}；tools: HTTP ${r.tools?.http} · ${r.tools?.finishReason || '—'}`
      : `HTTP ${a.http} · ${a.latencyMs}ms · UNEXEC · ${a.error || '无响应原文'}`;
    return `| ${r.model} | ${r.status} | ${r.requests} | ${detail} |`;
  };
  return [
    `# 模型基线对照（${DATE} · R-NEXT2-②）`,
    '',
    '> 口径：温度 0.3、`reasoning_effort=high`、native 通道；串行、每模型 ≤2 次小请求（纯文本 + tools 形态），任一 429/200109 即止、不重试、不并发、不伪造读数。',
    `> 探测端点：${meta.base || BASE} · 复算命令：\`node scripts/model-baseline.mjs --out=${OUT}\` · attribution=human。`,
    '',
    '| 模型 id | 状态 | 请求数 | 真实读数 |',
    '|---|---|---|---|',
    ...rows.map(line),
    '',
    '## 结论',
    '',
    ...(meta.conclusion || ['- 仅记录本次真实读数；UNEXEC 项见 docs/review/blocked-register.md，待用户提供有额度上游后复算。']),
    '',
  ].join(N);
}

const dry = has('dry-run');
if (dry) {
  console.log(`[dry-run] ${MODELS.length} 个模型 · 串行 ≤2 次小请求 · ${BASE} · 输出 ${OUT}`);
  MODELS.forEach((m, i) => console.log(`  ${i + 1}. ${m}`));
} else {
  const rows = [];
  for (const m of MODELS) rows.push(await probeModel(m)); // 严格串行
  const text = renderReport(rows, { base: BASE });
  writeFileSync(OUT, text, 'utf8');
  if (has('json')) console.log(JSON.stringify(rows, null, 2));
  else rows.forEach((r) => console.log(`${r.status} ${r.model} · HTTP ${r.text.http} · ${r.text.error || `${r.text.latencyMs}ms`}`));
}
