/**
 * 请求契约判据：槽位三元组（provider/model + apiKey/baseUrl）的配对与 SSRF 面。
 *
 * 为什么单独成文件：`tests/slot-reasoner.test.ts` 已 346/348 行（棘轮 ceiling 348），
 * 无余量再塞用例；且本文件考的是**请求契约**（zod schema），与槽位解析（resolveSlot）
 * 是两个不同的失效面——契约漏拦会让畸形输入一路走到上游才 404。
 *
 * 覆盖（对应审查项 B-3 / B-5）：
 *  - 三元组配对：reasonerApiKey / reasonerBaseUrl 单独出现必须 400，不得静默忽略；
 *  - SSRF 面：reasonerBaseUrl 必须 http(s)，且不得指向云元数据地址；
 *  - 合法三元组必须放行（防止校验过严把正常配置拦死）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/agent-schema-slot-contract.test.ts
 * 预期：全绿（本文件所有用例）。
 */
import { describe, expect, it } from 'vitest';
import { AgentRequestSchema } from '../src/validators/agent.schema.js';

const base = { provider: 'xfyun', model: 'spark-x2.6', message: 'hi' };

function parse(extra: Record<string, unknown>) {
  return AgentRequestSchema.safeParse({ ...base, ...extra });
}

/** 取出某字段上的 issue 消息，便于断言「错在哪」。 */
function issuesAt(result: ReturnType<typeof parse>, field: string): string[] {
  if (result.success) return [];
  return result.error.issues.filter((i) => i.path[0] === field).map((i) => i.message);
}

describe('槽位三元组配对 · 静默忽略比报错更贵', () => {
  it('reasonerApiKey 单独出现（无 provider/model）→ 400', () => {
    const r = parse({ reasonerApiKey: 'sk-own' });
    expect(r.success).toBe(false);
    expect(issuesAt(r, 'reasonerApiKey').join()).toContain('必须与 reasonerProvider');
  });

  it('reasonerBaseUrl 单独出现（无 provider/model）→ 400', () => {
    const r = parse({ reasonerBaseUrl: 'https://magpie/v1' });
    expect(r.success).toBe(false);
    expect(issuesAt(r, 'reasonerBaseUrl').join()).toContain('必须与 reasonerProvider');
  });

  it('只给 provider 不给 model → 400（既有成对纪律不回退）', () => {
    const r = parse({ reasonerProvider: 'magpie' });
    expect(r.success).toBe(false);
    expect(issuesAt(r, 'reasonerModel').join()).toContain('必须成对出现');
  });

  it('完整三元组 → 放行（校验不得过严）', () => {
    const r = parse({
      reasonerProvider: 'magpie',
      reasonerModel: 'auto/deepseek-v4.1-flash-1017',
      reasonerApiKey: 'sk-own',
      reasonerBaseUrl: 'https://magpie.example.com/v1',
    });
    expect(r.success).toBe(true);
  });
});

describe('reasonerBaseUrl · SSRF 面', () => {
  it('非 http(s) 协议（file://）→ 400', () => {
    const r = parse({
      reasonerProvider: 'magpie',
      reasonerModel: 'm',
      reasonerBaseUrl: 'file:///etc/passwd',
    });
    expect(r.success).toBe(false);
    expect(issuesAt(r, 'reasonerBaseUrl').join()).toContain('http(s)');
  });

  it('云元数据地址（169.254.169.254）→ 400', () => {
    const r = parse({
      reasonerProvider: 'magpie',
      reasonerModel: 'm',
      reasonerBaseUrl: 'http://169.254.169.254/latest/meta-data/',
    });
    expect(r.success).toBe(false);
    expect(issuesAt(r, 'reasonerBaseUrl').join()).toContain('元数据');
  });

  it('元数据地址的十进制/十六进制变体同样被拦（规范化后比对）', () => {
    // 2852039166 = 169.254.169.254；0xA9FEA9FE 同值。绕过点必须在规范化层堵死。
    for (const host of ['2852039166', '0xA9FEA9FE']) {
      const r = parse({
        reasonerProvider: 'magpie',
        reasonerModel: 'm',
        reasonerBaseUrl: `http://${host}/latest/meta-data/`,
      });
      expect(r.success, `host=${host} 必须被拦`).toBe(false);
    }
  });

  it('环回地址放行（本地 Ollama/vLLM 是产品能力，不是漏洞）', () => {
    // 设计取舍：本闸只拦云元数据，不拦环回/私网——个人本地工作台要连 127.0.0.1:11434。
    // 若将来引入「服务端代他人发起请求」的多租户场景，此处必须收紧。
    const r = parse({
      reasonerProvider: 'custom',
      reasonerModel: 'qwen2.5',
      reasonerBaseUrl: 'http://127.0.0.1:11434/v1',
    });
    expect(r.success).toBe(true);
  });
});
