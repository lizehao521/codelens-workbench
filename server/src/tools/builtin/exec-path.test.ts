/**
 * PATH 净化：白名单要成立，解析出的可执行文件路径就必须与 cwd 无关。
 *
 * 钉的失败模式：`PATH` 里的 `.` / 空段 / 相对段按**当前工作目录**解析，而 sys.exec
 * 的 cwd 由调用方指定（沙箱内 / 授权目录内）。不过滤时，Agent 先 `fs.write` 落一个
 * 同名可执行文件，再用白名单内的命令名发起调用 —— 名字过闸、执行的是刚落的文件。
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { absolutePathSegments } from './exec-path.js';

const ABS_A = process.platform === 'win32' ? 'C:\\Program Files\\nodejs' : '/usr/local/bin';
const ABS_B = process.platform === 'win32' ? 'D:\\tools' : '/opt/tools';

describe('absolutePathSegments', () => {
  it('丢弃 `.`、空段与相对段，只留绝对路径', () => {
    const raw = ['.', '', 'relative-dir', ABS_A, ABS_B].join(path.delimiter);

    expect(absolutePathSegments(raw)).toEqual([ABS_A, ABS_B]);
  });

  it('整条 PATH 都是相对段时返回空数组（调用方由此判定「解析不到」）', () => {
    expect(absolutePathSegments(['.', 'node_modules/.bin'].join(path.delimiter))).toEqual([]);
  });

  it('保留顺序（先命中先返回，与运行时行为一致）', () => {
    expect(absolutePathSegments([ABS_B, ABS_A].join(path.delimiter))).toEqual([ABS_B, ABS_A]);
  });

  it('Windows 盘符相对路径（C:bin）也不算绝对', () => {
    const raw = ['C:bin', ABS_A].join(path.delimiter);
    const result = absolutePathSegments(raw);
    expect(result).toContain(ABS_A);
    if (process.platform === 'win32') expect(result).not.toContain('C:bin');
  });

  it('空 PATH 返回空数组', () => {
    expect(absolutePathSegments('')).toEqual([]);
  });
});