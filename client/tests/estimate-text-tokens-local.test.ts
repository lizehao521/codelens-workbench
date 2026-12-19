// 功能真相裁决⑤：前端本地兜底 token 估算口径与服务端 token-estimator.ts 对齐。
// 中文曾按 4 字符/token 低估约 4 倍，导致中文会话占用条长期偏低、压缩预警不触发。

import { describe, expect, it } from 'vitest';
import { estimateTextTokensLocal } from '../src/lib/tool-format';

describe('estimateTextTokensLocal（CJK-aware，与服务端同口径）', () => {
  it('CJK 按 1 字符/token', () => {
    expect(estimateTextTokensLocal('汉'.repeat(100))).toBe(100);
    expect(estimateTextTokensLocal('这是一个中文测试字符串'.repeat(10))).toBe(110);
  });

  it('拉丁按 4 字符/token', () => {
    expect(estimateTextTokensLocal('a'.repeat(400))).toBe(100);
    expect(estimateTextTokensLocal('')).toBe(0);
  });

  it('混排按各自口径', () => {
    // 40 拉丁=10 + 20 汉字=20 => 30
    expect(estimateTextTokensLocal('a'.repeat(40) + '中'.repeat(20))).toBe(30);
  });

  it('韩文与全角标点计入 CJK', () => {
    expect(estimateTextTokensLocal('한'.repeat(50))).toBe(50);
    expect(estimateTextTokensLocal('，'.repeat(30))).toBe(30);
  });

  it('中文不再被低估：同一文本显著高于旧的 4 字符/token 口径', () => {
    const text = '本地 Agent 工作台会流式返回推理与工具调用结果';
    expect(estimateTextTokensLocal(text)).toBeGreaterThan(Math.ceil(text.length / 4));
  });
});
