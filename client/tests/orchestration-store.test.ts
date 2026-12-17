// 审计 P2 修复回归：API Key 不进 localStorage，拆到 sessionStorage（随标签页关闭失效）。
// 覆盖：保存时 localStorage 视图剥离密钥 / sessionStorage 单独落键 /
// withOrchestration 内存态密钥随请求发送 / 关闭槽位时密钥记录清空。

import { beforeEach, describe, expect, it } from 'vitest';
import { useOrchestrationStore, withOrchestration } from '../src/stores/orchestrationStore';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useOrchestrationStore.setState({ refine: null, reasoner: null });
});

describe('orchestrationStore 密钥分层（审计 P2）', () => {
  it('保存：localStorage 不含 apiKey，sessionStorage 单独存密钥', () => {
    useOrchestrationStore.getState().setReasoner({ provider: 'magpie', model: 'auto/deepseek', baseUrl: 'http://x/v1', apiKey: 'sk-secret' });
    const persisted = JSON.parse(localStorage.getItem('codeagent.orchestration.v1') ?? '{}');
    expect(persisted.reasoner.apiKey).toBeUndefined();
    expect(persisted.reasoner.provider).toBe('magpie');
    expect(persisted.reasoner.baseUrl).toBe('http://x/v1');
    const keys = JSON.parse(sessionStorage.getItem('codeagent.orchestration.keys.v1') ?? '{}');
    expect(keys.reasoner).toBe('sk-secret');
  });

  it('withOrchestration：内存态密钥随请求发送（发送时才读取）', () => {
    useOrchestrationStore.getState().setReasoner({ provider: 'magpie', model: 'auto/deepseek', apiKey: 'sk-secret' });
    const patch = withOrchestration();
    expect(patch.reasonerProvider).toBe('magpie');
    expect(patch.reasonerModel).toBe('auto/deepseek');
    expect(patch.reasonerApiKey).toBe('sk-secret');
  });

  it('同 Provider（无 baseUrl/apiKey）：不发送扩展字段（零回归）', () => {
    useOrchestrationStore.getState().setReasoner({ provider: 'nvidia', model: 'nvidia/m' });
    const patch = withOrchestration();
    expect(patch.reasonerBaseUrl).toBeUndefined();
    expect(patch.reasonerApiKey).toBeUndefined();
  });

  it('关闭思考槽：localStorage 记 null，密钥记录清空', () => {
    useOrchestrationStore.getState().setReasoner({ provider: 'magpie', model: 'm', apiKey: 'sk-secret' });
    useOrchestrationStore.getState().setReasoner(null);
    const persisted = JSON.parse(localStorage.getItem('codeagent.orchestration.v1') ?? '{}');
    expect(persisted.reasoner).toBeNull();
    const keys = JSON.parse(sessionStorage.getItem('codeagent.orchestration.keys.v1') ?? '{}');
    expect(keys.reasoner).toBe('');
  });
});
