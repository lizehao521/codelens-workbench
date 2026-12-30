// 批次 2.3：Markdown 导出文件名清洗 + 浏览器下载触发。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadTextFile, sanitizeFilename } from '../src/lib/download';

describe('sanitizeFilename', () => {
  const cases: Array<[string, string]> = [
    ['a/b\\c:d*e?f"g<h>i|j', 'a_b_c_d_e_f_g_h_i_j'],
    ['会话 导出', '会话_导出'],
    ['  会议 纪要  ', '会议_纪要'],
    ['', 'session'],
    ['   ', 'session'],
    ['///', 'session'],
    ['..标题__', '标题'],
    ['a'.repeat(100), 'a'.repeat(60)],
    ['x'.repeat(59) + ' y', 'x'.repeat(59)],
    ['a\u0000b\u001fc\u007fd', 'abcd'],
    ['\t\n 前后 \n', '前后'],
  ];

  it.each(cases)('sanitizeFilename(%j) → %j', (raw, expected) => {
    expect(sanitizeFilename(raw)).toBe(expected);
  });

  it('自定义 fallback', () => {
    expect(sanitizeFilename('', 'untitled')).toBe('untitled');
  });

  it('超长截断到 60 字符且不切断代理对', () => {
    expect(sanitizeFilename('长'.repeat(80)).length).toBe(60);
    const emoji = sanitizeFilename('😀'.repeat(80));
    expect(emoji).toBe('😀'.repeat(60));
    expect(Array.from(emoji).length).toBe(60);
  });
});

describe('downloadTextFile', () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock-url');
  const revokeObjectURL = vi.fn();
  let clickSpy: ReturnType<typeof vi.spyOn>;
  let clicked: { download: string; href: string } | null = null;

  beforeEach(() => {
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    clicked = null;
    (URL as unknown as Record<string, unknown>).createObjectURL = createObjectURL;
    (URL as unknown as Record<string, unknown>).revokeObjectURL = revokeObjectURL;
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = { download: this.download, href: this.href };
    });
  });

  afterEach(() => {
    clickSpy.mockRestore();
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
    vi.unstubAllGlobals();
  });

  it('创建 Blob URL、触发临时 <a download> 点击并延迟 revoke', async () => {
    downloadTextFile('会话.md', '# 标题\n\n正文');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toContain('text/markdown');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual({ download: '会话.md', href: 'blob:mock-url' });
    // 临时 anchor 立即移除；revoke 延迟到下一个宏任务，避免同步回收导致下载失败
    expect(document.querySelectorAll('a[download="会话.md"]').length).toBe(0);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 10));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});
