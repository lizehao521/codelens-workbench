/**
 * 判据 · UTF-8 字节边界裁剪（`utils/utf8.ts`）。
 *
 * `utf8TrimIncompleteTail` / `utf8TrimIncompleteHead` 是 `sys.exec` 与 `fs.read`
 * 「按字节截断 → toString('utf8')」两处接缝的唯一字符边界闸；此前 tests/ 0 命中。
 * 不变式：裁剪后的缓冲两端的解码不得产出 U+FFFD（替换符），且**完整字符一个不许丢**。
 */
import { describe, expect, it } from 'vitest';
import { utf8TrimIncompleteHead, utf8TrimIncompleteTail } from '../src/utils/utf8.js';

const b = (...bytes: number[]) => Buffer.from(bytes);
const hex = (buf: Buffer) => buf.toString('hex');

describe('utf8 · 尾部裁剪（utf8TrimIncompleteTail）', () => {
  it('完整字符一律不动：ASCII / 2 字节 / 3 字节 / 4 字节', () => {
    const ascii = Buffer.from('abc', 'utf8');
    expect(utf8TrimIncompleteTail(ascii)).toBe(ascii);
    for (const ch of ['é', '中', '😀']) {
      const buf = Buffer.from(`x${ch}`, 'utf8');
      expect(hex(utf8TrimIncompleteTail(buf))).toBe(buf.toString('hex'));
    }
  });

  it('半截 2 字节字符被整体丢弃（C3）', () => {
    expect(utf8TrimIncompleteTail(b(0xc3)).equals(b())).toBe(true);
    expect(utf8TrimIncompleteTail(b(0x41, 0xc3)).equals(b(0x41))).toBe(true);
  });

  it('半截 3 字节字符（E4 B8）被整体丢弃', () => {
    expect(utf8TrimIncompleteTail(b(0xe4, 0xb8)).equals(b())).toBe(true);
    expect(utf8TrimIncompleteTail(b(0x41, 0xe4, 0xb8)).equals(b(0x41))).toBe(true);
    // 完整 3 字节（E4 B8 AD）必须保留
    expect(hex(utf8TrimIncompleteTail(b(0x41, 0xe4, 0xb8, 0xad)))).toBe('41e4b8ad');
  });

  it('半截 4 字节字符（F0 9F 98）被整体丢弃；完整 4 字节保留', () => {
    expect(utf8TrimIncompleteTail(b(0xf0, 0x9f, 0x98)).equals(b())).toBe(true);
    expect(utf8TrimIncompleteTail(b(0x41, 0xf0, 0x9f, 0x98)).equals(b(0x41))).toBe(true);
    expect(hex(utf8TrimIncompleteTail(b(0x41, 0xf0, 0x9f, 0x98, 0x80)))).toBe('41f09f9880');
  });

  it('空缓冲原样返回（不得抛错）', () => {
    expect(utf8TrimIncompleteTail(b()).length).toBe(0);
  });

  it('截断后的解码不含 U+FFFD', () => {
    const text = '中文😀abc';
    const bytes = Buffer.from(text, 'utf8');
    for (let cut = 0; cut <= bytes.length; cut += 1) {
      const trimmed = utf8TrimIncompleteTail(bytes.subarray(0, cut));
      expect(trimmed.toString('utf8').includes('\uFFFD')).toBe(false);
    }
  });
});

describe('utf8 · 头部裁剪（utf8TrimIncompleteHead）', () => {
  it('完整首字符不动；空缓冲原样返回', () => {
    const buf = Buffer.from('中文', 'utf8');
    expect(hex(utf8TrimIncompleteHead(buf))).toBe(buf.toString('hex'));
    expect(utf8TrimIncompleteHead(b()).length).toBe(0);
  });

  it('开头连续续字节（0x80-0xBF）被剥掉：2 字节 / 3 字节', () => {
    expect(utf8TrimIncompleteHead(b(0xb8, 0xad, 0x41)).equals(b(0x41))).toBe(true);
    expect(utf8TrimIncompleteHead(b(0x9f, 0x98, 0x80, 0x41)).equals(b(0x41))).toBe(true);
  });

  it('全是续字节 → 空缓冲', () => {
    expect(utf8TrimIncompleteHead(b(0x80)).length).toBe(0);
    expect(utf8TrimIncompleteHead(b(0x80, 0x80, 0x80)).length).toBe(0);
  });

  it('以 lead 字节开头的缓冲不动（lead 是完整字符的起点）', () => {
    const buf = b(0xe4, 0xb8, 0xad);
    expect(hex(utf8TrimIncompleteHead(buf))).toBe('e4b8ad');
  });

  it('任意切点的 head/tail 双裁拼接后解不出 U+FFFD', () => {
    const buf = Buffer.from('前置中文😀尾巴', 'utf8');
    for (let cut = 0; cut <= buf.length; cut += 1) {
      const head = utf8TrimIncompleteTail(buf.subarray(0, cut)).toString('utf8');
      const tail = utf8TrimIncompleteHead(buf.subarray(cut)).toString('utf8');
      expect((head + tail).includes('\uFFFD')).toBe(false);
    }
  });
});
