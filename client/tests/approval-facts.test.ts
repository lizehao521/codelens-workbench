// 审批卡「首屏三要素」纯函数判据（移动端 / 无障碍 / 功能真相共识）
//
// 为什么单独测：三要素是人在放行前唯一能核实的「状态 / 风险 / 影响」事实。
// 尤其「影响范围」刻意替代原型里的「本次成本 ¥」——契约无逐次成本字段，
// 一旦有人误改回虚构金额，这组判据必须能红。

import { describe, expect, it } from 'vitest';
import {
  impactFactOf,
  riskHintOf,
  riskLabelOf,
} from '../src/components/product/ApprovalFacts';
import type { EffectPreview } from '../src/types';

function effect(over: Partial<EffectPreview> = {}): EffectPreview {
  return {
    reversible: true,
    summary: '覆盖 a.txt',
    items: [{ kind: 'file', path: 'a.txt', exists: true, bytes: 100, itemCount: null }],
    itemCount: 3,
    recoverable: true,
    recoveryNote: '可用写前快照恢复',
    ...over,
  } as EffectPreview;
}

describe('风险标签 / 提示：未知枚举不得静默空白（Round 27 延续）', () => {
  it('已知风险给出中文标签与白话提示', () => {
    expect(riskLabelOf('low')).toBe('低风险');
    expect(riskLabelOf('medium')).toBe('中风险');
    expect(riskLabelOf('high')).toBe('高风险');
    expect(riskHintOf('high')).toContain('不可逆');
  });

  it('未知风险仍给出可见兜底，提示不为空', () => {
    expect(riskLabelOf('critical')).toBe('未知风险');
    expect(riskHintOf('future_level').length).toBeGreaterThan(0);
    expect(riskHintOf('future_level')).toContain('谨慎');
  });
});

describe('影响范围：取自服务端 effect，绝不虚构金额', () => {
  it('无 effect → 明确标「无文件写入」，不编造条目数', () => {
    const f = impactFactOf(null);
    expect(f.none).toBe(true);
    expect(f.value).toBe('无文件写入');
    expect(f.value).not.toMatch(/¥|\d/);
  });

  it('可逆改动 → 条目数 + 可恢复，带恢复符号语义', () => {
    const f = impactFactOf(effect());
    expect(f.value).toContain('3 项改动');
    expect(f.value).toContain('可恢复');
    expect(f.irreversible).toBe(false);
  });

  it('不可逆改动 → 标「不可恢复」并置不可逆，用于冗余编码', () => {
    const f = impactFactOf(effect({ reversible: false, recoverable: false }));
    expect(f.value).toContain('不可恢复');
    expect(f.irreversible).toBe(true);
  });

  it('itemCount 未知时不编造数字，但仍说明有改动', () => {
    const f = impactFactOf(effect({ itemCount: null as unknown as number }));
    expect(f.value).not.toMatch(/\d/);
    expect(f.value).toContain('有改动');
  });

  it('全链路不出现虚构货币符号', () => {
    for (const e of [null, effect(), effect({ reversible: false })]) {
      expect(impactFactOf(e).value).not.toContain('¥');
    }
  });
});
