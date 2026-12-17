/**
 * 召回查询改写（`recall-query.ts`）纯函数契约（CRR-2026-03 / D-10）。
 *
 * 被钉死的不变量：
 *   1. 关键词化后，整句自然语言查询仍能抽出有区分度的检索词（AC-R01 / AC-R02 的 L3 半边）。
 *   2. `%` 与 `\` 是硬分隔符 → 关键词模式结构上不可能产出 LIKE 通配符（AC-R12 第一层）。
 *   3. 标识符（`snake_case` / `kebab-case` / 路径）原样保真，不被二次拆词（AC-R07）。
 *   4. 空集即零检索，不回退整句（AC-R04）；顺序与去重必须确定（AC-R09）。
 *   5. 合并按 sessionId 唯一，命中词数 → 时间 → 码元序排序（AC-R08 / AC-R09）。
 */

import { describe, expect, it } from 'vitest';
import {
  STOPWORDS,
  extractKeywords,
  mergeCandidates,
  parseQueryMode,
  prepareRecallQuery,
  type RecallCandidate,
} from '../src/services/agent/recall-query.js';

/** 候选工厂：只覆盖需要变化的字段。 */
function cand(sessionId: string, opts: Partial<RecallCandidate> = {}): RecallCandidate {
  return {
    sessionId,
    matchedKeywords: 1,
    source: 'message',
    updatedAt: 0,
    snippet: `片段-${sessionId}`,
    title: `会话-${sessionId}`,
    project: '',
    ...opts,
  };
}

const texts = (message: string, k = 6) => extractKeywords(message, k).keywords.map((x) => x.text);

describe('extractKeywords — 缺陷骨架与基本过滤', () => {
  it('Q1 整句消息只留下有区分度的 ZZQKEY，停用词全部丢弃', () => {
    const r = extractKeywords('ZZQKEY how did we handle this last time', 6);
    expect(r.keywords.map((x) => x.text)).toEqual(['ZZQKEY']);
    expect(r.dropped.every((d) => d.reason === 'stopword')).toBe(true);
    expect(r.dropped.map((d) => d.raw)).toContain('how');
  });

  it('Q2 空串 → 无关键词、无丢弃记录', () => {
    expect(extractKeywords('', 6)).toEqual({ keywords: [], dropped: [] });
  });

  it('Q3 纯标点 → 无候选段', () => {
    expect(extractKeywords('，。！？——', 6).keywords).toEqual([]);
  });

  it('Q4 纯停用词 → 0 个关键词（调用方据此零检索，AC-R04）', () => {
    const r = extractKeywords('how are you today', 6);
    expect(r.keywords).toEqual([]);
    expect(r.dropped.every((d) => d.reason === 'stopword')).toBe(true);
  });
});

describe('extractKeywords — 长度与保真', () => {
  it('Q5 单字符丢弃，两字符保留（长度按码点）', () => {
    const r = extractKeywords('a 我 x1', 6);
    expect(r.keywords.map((x) => x.text)).toEqual(['x1']);
    expect(r.dropped.some((d) => d.raw === 'a' && d.reason === 'too_short')).toBe(true);
    expect(r.dropped.some((d) => d.raw === '我' && d.reason === 'too_short')).toBe(true);
  });

  it('Q6 超长 token 截断到 32 码点而非丢弃', () => {
    const r = extractKeywords('A'.repeat(33), 6);
    expect(r.keywords).toHaveLength(1);
    expect([...r.keywords[0]!.text]).toHaveLength(32);
  });

  it('Q7 标识符保真：kebab / snake / 路径冒号均不拆词', () => {
    const r = extractKeywords('run-recall-slot AGENT_RECALL_ENABLED a.b/c:d', 6);
    expect(r.keywords.map((x) => x.text)).toEqual(['run-recall-slot', 'AGENT_RECALL_ENABLED', 'a.b/c:d']);
    expect(r.keywords.every((x) => x.origin === 'identifier')).toBe(true);
  });

  it('Q8 代码片段 LIKE \'%q%\'：保留 LIKE，丢弃单字符 q 并记录原因', () => {
    const r = extractKeywords("LIKE '%q%'", 6);
    expect(r.keywords.map((x) => x.text)).toEqual(['LIKE']);
    expect(r.dropped).toContainEqual({ raw: 'q', reason: 'too_short' });
  });

  it('Q9 emoji 按码点计：单个 emoji 太短，两个保留', () => {
    expect(extractKeywords('😀', 6).keywords).toEqual([]);
    expect(texts('😀😀')).toEqual(['😀😀']);
  });

  it('Q10 通配符被切掉：100% → 100，且任何检索词都不含 % 或反斜杠', () => {
    expect(texts('100%')).toEqual(['100']);
    const r = extractKeywords('a%b\\c', 6);
    expect(r.keywords.every((x) => !x.text.includes('%') && !x.text.includes('\\'))).toBe(true);
  });
});

describe('extractKeywords — 上限、去重与确定性', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => `k${String(i).padStart(2, '0')}`).join(' ');

  it('Q11 K 上限生效：20 个实义词在 K=2 / 6 / 10 下分别只留 2 / 6 / 10', () => {
    expect(texts(twenty, 2)).toHaveLength(2);
    expect(texts(twenty, 6)).toHaveLength(6);
    expect(texts(twenty, 10)).toHaveLength(10);
    expect(extractKeywords(twenty, 6).dropped.some((d) => d.reason === 'over_limit')).toBe(true);
  });

  it('Q12 去重按精确串、保持首次出现序（ALPHA 与 alpha 视为不同）', () => {
    const r = extractKeywords('beta alpha beta ALPHA', 6);
    expect(r.keywords.map((x) => x.text)).toEqual(['beta', 'alpha', 'ALPHA']);
    expect(r.keywords.map((x) => x.order)).toEqual([0, 1, 2]);
    expect(r.dropped).toContainEqual({ raw: 'beta', reason: 'duplicate' });
  });
});

describe('mergeCandidates — OR 语义与排序', () => {
  it('Q13 不同关键词命中不同会话：全部保留（OR 语义）', () => {
    const r = mergeCandidates([[cand('A')], [cand('B')]]);
    expect(r.map((x) => x.sessionId)).toEqual(['A', 'B']);
  });

  it('Q14 同一会话被两个词命中：只留一条，matchedKeywords=2', () => {
    const r = mergeCandidates([[cand('X')], [cand('X')]]);
    expect(r).toHaveLength(1);
    expect(r[0]!.matchedKeywords).toBe(2);
  });

  it('Q15 同命中数、同时间：summary 记录优先作为代表', () => {
    const r = mergeCandidates([
      [cand('X', { source: 'message', snippet: '正文片段' })],
      [cand('X', { source: 'summary', snippet: '摘要片段' })],
    ]);
    expect(r[0]!.source).toBe('summary');
    expect(r[0]!.snippet).toBe('摘要片段');
  });

  it('Q16 排序：命中词数↓ → updatedAt↓ → sessionId 码元↑，且重复调用全等', () => {
    // b、c 各命中 2 词（updatedAt=5）；a 命中 1 词但更新（updatedAt=9）。
    const groups = [[cand('b', { updatedAt: 5 }), cand('a', { updatedAt: 9 })], [cand('c', { updatedAt: 5 }), cand('b')]];
    const first = mergeCandidates(groups).map((x) => x.sessionId);
    // b、c 都是 2 词（b 排前因 sessionId 码元小）；a 只有 1 词，即使 updatedAt 更新也排最后。
    expect(first).toEqual(['b', 'a', 'c']);
    expect(mergeCandidates(groups).map((x) => x.sessionId)).toEqual(first);
    expect(JSON.stringify(mergeCandidates(groups))).toBe(JSON.stringify(mergeCandidates(groups)));
  });

  it('Q17 空输入不抛错', () => {
    expect(mergeCandidates([])).toEqual([]);
    expect(mergeCandidates([[], []])).toEqual([]);
  });
});

describe('parseQueryMode / prepareRecallQuery / STOPWORDS', () => {
  it('Q18 白名单归一：非法值回落 keywords 且绝不抛错', () => {
    expect(parseQueryMode('raw')).toBe('raw');
    expect(parseQueryMode('RAW')).toBe('raw');
    expect(parseQueryMode('  Keywords ')).toBe('keywords');
    expect(parseQueryMode('')).toBe('keywords');
    expect(() => parseQueryMode('bogus')).not.toThrow();
    expect(parseQueryMode('bogus')).toBe('keywords');
  });

  it('Q18b prepareRecallQuery：raw 不切分、空串为空；keywords 走抽取', () => {
    expect(prepareRecallQuery('  hi  ', 'raw', 6).keywords.map((x) => x.text)).toEqual(['hi']);
    expect(prepareRecallQuery('   ', 'raw', 6).keywords).toEqual([]);
    expect(prepareRecallQuery('ZZQKEY how did we', 'keywords', 6).keywords.map((x) => x.text)).toEqual(['ZZQKEY']);
  });

  it('Q19 停用词表可审计：含虚词、不含实义词/标识符', () => {
    expect(STOPWORDS.has('how')).toBe(true);
    expect(STOPWORDS.has('我们')).toBe(true);
    expect(STOPWORDS.has('ZZQKEY')).toBe(false);
    expect(STOPWORDS.has('run-recall-slot')).toBe(false);
    expect(STOPWORDS.size).toBeGreaterThanOrEqual(40);
  });

  it('Q20 中文长句走 2-gram，短中文词保持整词（U-05）', () => {
    const long = extractKeywords('上次我们处理数据库连接池泄漏的问题是怎么解决的', 6);
    expect(long.keywords.length).toBe(6);
    expect(long.keywords.map((x) => x.text)).not.toContain('上次我们处理数据库连接池泄漏的问题是怎么解决的');
    expect(long.keywords.some((x) => ['数据', '据库', '连接', '接池', '泄漏'].includes(x.text))).toBe(true);
    // 短中文词（<8 码点）不切分，避免把正常词打碎。
    expect(extractKeywords('回滚重试', 6).keywords.map((x) => x.text)).toEqual(['回滚重试']);
  });
});