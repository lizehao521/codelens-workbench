/**
 * 判据 · sys.exec 的有界输出收集器（`tools/builtin/sys-exec.sink.ts`）。
 *
 * 文件头三条不变式此前只有注释没有判据（tests/ 下 makeSink 0 命中）：
 *   1. 容量：text() 字节数 ≤ limitBytes；
 *   2. 边界：头/尾接缝必须落在 UTF-8 字符边界（中文/emoji 不出 U+FFFD）；
 *   3. 复杂度：push 摊还 O(1)（大量小 chunk 不退化）。
 * 其中 2 在「未截断但已过 headLimit」分支曾被绕过（见 sys-exec.sink.ts 的修复注释）。
 */
import { describe, expect, it } from 'vitest';
import { makeSink, TRUNCATE_NOTICE_RESERVE } from '../src/tools/builtin/sys-exec.sink.js';

const byteLen = (s: string) => Buffer.byteLength(s, 'utf8');

describe('sys-exec.sink · 容量不变式', () => {
  it('100 KB ASCII：truncated=true、text 字节 ≤ limit、头尾保留、bytesTotal 是真实值', () => {
    const sink = makeSink(8192);
    sink.push(Buffer.from('x'.repeat(100_000), 'utf8'));
    expect(sink.truncated).toBe(true);
    expect(sink.bytesTotal).toBe(100_000);
    const out = sink.text();
    expect(byteLen(out)).toBeLessThanOrEqual(8192);
    expect(out.startsWith('x')).toBe(true);
    expect(out.trimEnd().endsWith('x')).toBe(true);
    expect(out).toContain('已截断');
  });

  it('预算预留：limitBytes 很小时也不越线（usable = limit - reserve）', () => {
    const sink = makeSink(TRUNCATE_NOTICE_RESERVE + 10);
    sink.push(Buffer.from('abcdef'.repeat(100), 'utf8'));
    expect(sink.truncated).toBe(true);
    expect(byteLen(sink.text())).toBeLessThanOrEqual(TRUNCATE_NOTICE_RESERVE + 10);
  });

  it('未超限时不加截断提示、内容逐字节等于原文', () => {
    const sink = makeSink(1000);
    const text = 'a'.repeat(100);
    sink.push(Buffer.from(text, 'utf8'));
    expect(sink.truncated).toBe(false);
    expect(sink.text()).toBe(text);
  });

  it('恰好 total === usable 仍算未截断（边界口径 = 大于才算截断）', () => {
    const limit = 1000;
    const usable = limit - TRUNCATE_NOTICE_RESERVE; // 952
    const sink = makeSink(limit);
    sink.push(Buffer.from('a'.repeat(usable), 'utf8'));
    expect(sink.truncated).toBe(false);
    expect(sink.text()).toBe('a'.repeat(usable));
    sink.push(Buffer.from('a', 'utf8'));
    expect(sink.truncated).toBe(true);
  });
});

describe('sys-exec.sink · UTF-8 接缝不变式', () => {
  it('未截断但已过 headLimit：head/tail 接缝不得出现 U+FFFD（必须还原原文）', () => {
    // limit=1000 → usable=952、headLimit=476、tailLimit=476。798 字节中文跨接缝。
    const sink = makeSink(1000);
    const original = '中'.repeat(266); // 798 字节
    sink.push(Buffer.from(original, 'utf8'));
    expect(sink.truncated).toBe(false);
    const out = sink.text();
    expect(out.includes('\uFFFD')).toBe(false);
    expect(out).toBe(original);
  });

  it('已截断：head/tail 两端各自退到字符边界，文本无 U+FFFD 且首尾仍是完整字符', () => {
    const sink = makeSink(1000);
    sink.push(Buffer.from('中'.repeat(1000), 'utf8')); // 3000 字节
    expect(sink.truncated).toBe(true);
    const out = sink.text();
    expect(out.includes('\uFFFD')).toBe(false);
    expect(out.startsWith('中')).toBe(true);
    expect(out).toContain('已截断');
    expect(byteLen(out)).toBeLessThanOrEqual(1000);
  });

  it('emoji（4 字节）跨接缝同样不出 U+FFFD', () => {
    const sink = makeSink(1000);
    sink.push(Buffer.from('😀'.repeat(300), 'utf8')); // 1200 字节 → 已截断
    expect(sink.text().includes('\uFFFD')).toBe(false);
    const small = makeSink(1000);
    small.push(Buffer.from('😀'.repeat(100), 'utf8')); // 400 字节 → 未截断
    expect(small.text()).toBe('😀'.repeat(100));
  });

  it('任意字节切点：单次 push 切在字符中间也不出 U+FFFD', () => {
    const bytes = Buffer.from('前置中文😀尾巴', 'utf8');
    for (let cut = 1; cut < bytes.length; cut += 1) {
      const sink = makeSink(40 + cut); // 让 usable 落在各种位置
      sink.push(bytes.subarray(0, cut));
      sink.push(bytes.subarray(cut));
      expect(sink.text().includes('\uFFFD')).toBe(false);
    }
  });
});

describe('sys-exec.sink · 摊还 O(1)（大量小 chunk）', () => {
  it('10000 个 1 字节 chunk：bytesTotal 准确、折叠后仍有界、无 U+FFFD', () => {
    const sink = makeSink(500);
    for (let i = 0; i < 10_000; i += 1) sink.push(Buffer.from('y', 'utf8'));
    expect(sink.bytesTotal).toBe(10_000);
    expect(sink.truncated).toBe(true);
    const out = sink.text();
    expect(byteLen(out)).toBeLessThanOrEqual(500);
    expect(out.includes('\uFFFD')).toBe(false);
    expect(out.trimEnd().endsWith('y')).toBe(true);
  });

  it('readonly 字段：bytesTotal 与 truncated 是即时读数（随时可查）', () => {
    const sink = makeSink(100);
    expect(sink.bytesTotal).toBe(0);
    expect(sink.truncated).toBe(false);
    sink.push(Buffer.from('z'.repeat(60), 'utf8'));
    expect(sink.bytesTotal).toBe(60);
    expect(sink.truncated).toBe(true); // usable = 52
  });
});
