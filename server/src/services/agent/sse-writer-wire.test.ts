/**
 * SSE 出站体积闸（fitWirePayload）。
 *
 * 钉的失败模式：`tool_result` 帧里带工具**完整 payload**，`fs.read` 的 maxBytes 上限
 * 是 10 MiB，而 `SseWriter` 的 pending 阈值只有 8 MiB —— 读一个大文件就足以把
 * `onOverflow → requestController.abort()` 触发，合法的读取把整个 run 打死。
 *
 * 契约：
 *  1) 小载荷**原样**返回（同一个对象引用），不引入任何额外语义；
 *  2) 超限时先裁超长字符串，保留 payload 形状（前端照常渲染）并标 truncated；
 *  3) 裁完仍超限，把 data 换成 null 并标 dataOmitted（resultId / artifactPath 仍在）；
 *  4) 非 tool_result 事件一律不动（只让这一条通道有体积语义）。
 */
import { describe, expect, it } from 'vitest';
import { fitWirePayload } from './sse-writer.js';

const MAX = 1024 * 1024;

describe('fitWirePayload', () => {
  it('小载荷原样返回（引用不变）', () => {
    const payload = { callId: 'c1', resultId: 7, data: { content: 'hello' } };
    const fitted = fitWirePayload('tool_result', payload, MAX);

    expect(fitted.clipped).toBe(false);
    expect(fitted.payload).toBe(payload);
  });

  it('超大字符串被裁到可发送尺寸，诊断字段与 id 全部保留', () => {
    const payload = {
      callId: 'c2',
      resultId: 9,
      resultIdLabel: 'r9',
      data: { kind: 'file', path: 'big.bin', bytes: 9_000_000, content: 'q'.repeat(9_000_000) },
    };
    const fitted = fitWirePayload('tool_result', payload, MAX);

    expect(fitted.clipped).toBe(true);
    const wire = fitted.payload as { callId: string; resultId?: number; truncated?: boolean; data: { path: string; bytes: number; content: string } };
    expect(wire.callId).toBe('c2');
    expect(wire.resultId).toBe(9);
    expect(wire.truncated).toBe(true);
    expect(wire.data.path).toBe('big.bin');
    expect(wire.data.bytes).toBe(9_000_000);
    expect(wire.data.content).toContain('已裁');
    expect(Buffer.byteLength(JSON.stringify(fitted.payload), 'utf8')).toBeLessThanOrEqual(MAX);
  });

  it('裁字符串仍超限时整体摘掉 data（证据留在 resultId / artifactPath）', () => {
    const payload = {
      callId: 'c3',
      resultId: 11,
      artifactPath: '.artifacts/11.json',
      data: { content: 'w'.repeat(50_000) },
    };
    const fitted = fitWirePayload('tool_result', payload, 200);

    expect(fitted.clipped).toBe(true);
    const wire = fitted.payload as { data: unknown; dataOmitted?: boolean; resultId?: number; artifactPath?: string };
    expect(wire.data).toBeNull();
    expect(wire.dataOmitted).toBe(true);
    expect(wire.resultId).toBe(11);
    expect(wire.artifactPath).toBe('.artifacts/11.json');
  });

  it('非 tool_result 事件不受影响（delta 大块也照旧）', () => {
    const payload = { delta: 'd'.repeat(2_000_000) };
    const fitted = fitWirePayload('delta', payload, MAX);

    expect(fitted.clipped).toBe(false);
    expect(fitted.payload).toBe(payload);
  });
});