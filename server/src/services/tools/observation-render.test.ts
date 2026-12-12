/**
 * observation-render 的截断契约。
 *
 * 钉的是「**丢字节必须说出来**」这条不变式：
 *  1) 单行超大 payload（minified JSON / 压缩包内容）被裁断时，旧实现
 *     `moreInPayload=false && moreInFile=false` 会**连提示都不给**，模型拿到半截
 *     内容却以为完整 —— 静默数据丢失。
 *  2) 首行被裁时，续读提示不能只说「从第 X+1 行开始」：fs.read 没有字符偏移参数，
 *     跳行等于让第 X 行剩余部分永远消失，必须显式说明「该行未读完」并给补救路径。
 *  3) 归档提示不能说「用 lineStart/lineEnd 读 .artifacts」：那是 JSON 快照，
 *     行号与原文不对齐；且与文件类观察里「不要读归档」的指令自相矛盾。
 */
import { describe, expect, it } from 'vitest';
import { OBSERVATION_MAX_TOKENS, renderToolObservation } from './observation-render.js';

function renderFile(content: string, overrides: Record<string, unknown> = {}, args: Record<string, unknown> = {}) {
  return renderToolObservation({
    toolName: 'fs.read',
    source: 'builtin',
    summary: `已读取文件（${content.length} 字节）`,
    data: {
      kind: 'file',
      path: 'big.min.json',
      sizeBytes: content.length,
      truncated: false,
      lines: { returned: content.split('\n').length, total: content.split('\n').length },
      content,
      ...overrides,
    },
    serialized: '',
    artifactPath: null,
    maxResultChars: 1_000_000,
    args: { path: 'big.min.json', ...args },
  });
}

describe('renderToolObservation —— 单行超大 payload', () => {
  it('裁断时必须给出截断提示，不许静默丢数据', () => {
    const text = renderFile('x'.repeat(20_000));

    expect(text).toContain('结果已截断');
    expect(text).toContain('该行未读完');
    // 单行没有「第 2 行」：绝不能建议用 lineStart=2 续读（那是没有内容的空行）。
    expect(text).not.toContain('lineStart=2');
    // 必须给出可行的补救路径，而不是「自己想办法」。
    expect(text).toContain('code.search');
  });

  it('首行超长 + 后续行：提示不能说「直接跳到第 2 行」了事', () => {
    const text = renderFile(`${'y'.repeat(20_000)}\nsecond line`);

    expect(text).toContain('结果已截断');
    expect(text).toContain('第 1 行过长');
    expect(text).toContain('该行未读完');
  });

  it('内容完整放得下时不得凭空加截断提示（避免噪声反向污染接地）', () => {
    const text = renderFile('alpha\nbeta\ngamma');

    expect(text).not.toContain('结果已截断');
    expect(text).toContain('1\talpha');
    expect(text).toContain('3\tgamma');
  });

  it('渲染结果仍在 token 硬顶附近（裁剪不是把闸门抬掉）', () => {
    const text = renderFile('z'.repeat(200_000));
    // 允许少量浮动（边界包裹与提示文本由外层循环补偿），但不得回到「整段塞进去」。
    expect(text.length).toBeLessThan(OBSERVATION_MAX_TOKENS * 8);
  });
});

describe('renderToolObservation —— 归档提示口径', () => {
  it('归档是 JSON 快照：只允许按 keyword 检索，不许按行号当原文读', () => {
    const serialized = JSON.stringify({ hits: Array.from({ length: 200 }, (_, i) => ({ line: i, text: 'x'.repeat(80) })) });
    const text = renderToolObservation({
      toolName: 'code.search',
      source: 'builtin',
      summary: '命中 200 处',
      data: { hits: Array.from({ length: 200 }, (_, i) => ({ line: i, text: 'x'.repeat(80) })) },
      serialized,
      artifactPath: '.artifacts/abc.json',
      maxResultChars: 400,
      args: {},
    });

    expect(text).toContain('结果已截断');
    expect(text).toContain('JSON 快照');
    expect(text).toContain('keyword');
    // 旧文案把模型引向必然失败的「lineStart/lineEnd 续读」。
    expect(text).not.toMatch(/lineStart\/lineEnd 参数/);
  });
});