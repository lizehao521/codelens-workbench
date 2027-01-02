/**
 * R149-B2 characterization：server/scripts/author-task.ts 函数群抽到 lib/author-*.ts。
 * 锁住拆分前后导出一致（sha256 指纹基线）、主脚本同名 re-export、各新模块 ≤300 行。
 * attribution=human（server/scripts 与 tests 属人所有）。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authorPrompt,
  exportsOf,
  schemaOf,
  judgeLint,
  resolveAuthorModel,
  authorPrecheck,
  type Proposal,
} from '../../scripts/author-task.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SERVER = path.resolve(process.cwd());

const defect: Proposal = {
  id: 'demo-defect',
  title: '示例缺陷',
  gap: '某工具在空输入时抛异常',
  evidence: ['e1', 'e2'],
  targetFile: 'src/tools/builtin/fs-write.tool.ts',
  observable: '返回 invalid_args',
  boundary: '不得改 schema',
  gapType: 'defect',
};
const cap: Proposal = { ...defect, id: 'demo-cap', gapType: 'capability' };
const noType: Proposal = { ...defect, id: 'demo-none', gapType: undefined };

const GOOD = [
  "import { describe, expect, it } from 'vitest';",
  "import { fsWriteTool } from '../../src/tools/builtin/fs-write.tool.js';",
  "it('a', () => { expect(1).toBe(1); expect(fsWriteTool).toBeTruthy(); });",
  "it('b', () => { expect('x').not.toBe('y'); });",
  "it('c', async () => { await expect(Promise.reject(new Error('x'))).rejects.toThrow('x'); });",
].join('\n');

describe('R149-B2 author-task 函数群拆分', () => {
  it('authorPrompt 三组指纹与拆分前一致（零行为变化）', () => {
    expect(sha(authorPrompt(defect, 'export const x: number;'))).toBe(
      'e82d046add8daac6c8b31cb4007915d906ae65c4167b211eb37e98607d0a60fa',
    );
    expect(sha(authorPrompt(cap, ''))).toBe('a117a601b4c10e5fded175528534d4eb6888926fee8ed037954234c9bfdcaab2');
    expect(sha(authorPrompt(noType, 'sig', '上一版编译报错'))).toBe(
      'b46a55d0351eabe42627fa5e96f572beb5fa5afddef9420ad474daec051f7a09',
    );
  });

  it('exportsOf / schemaOf 指纹与拆分前一致（真实靶子 + 缺失返回空串）', () => {
    expect(sha(exportsOf('src/tools/builtin/fs-write.tool.ts'))).toBe(
      '85b694ee2a9f4e4b8e5a0f787a6babd375bd5bee9f4c9e956b9e3fc7a29c6997',
    );
    expect(sha(schemaOf('src/tools/builtin/fs-write.tool.ts'))).toBe(
      '63a72c6845fa9095138c0f9b6ae4ffe7030b693a3230321f9d5811427a04a4cd',
    );
    expect(exportsOf('src/nope.ts')).toBe('');
    expect(schemaOf('src/nope.ts')).toBe('');
  });

  it('judgeLint 判决原样（通过 / 缺导入 / summary 断言 / 无反向断言）', () => {
    const target = 'src/tools/builtin/fs-write.tool.ts';
    expect(judgeLint(GOOD, target)).toEqual({ ok: true });
    expect(judgeLint('const x = 1;', target)).toEqual({ ok: false, reason: '缺少 vitest 导入' });
    expect(judgeLint(GOOD + "\nit('d', () => { expect(x.summary).toBe('ok'); });", target).ok).toBe(false);
    const noNeg = [
      "import { describe, expect, it } from 'vitest';",
      "import '../../src/tools/builtin/fs-write.tool.js';",
      "import { describe as d } from 'vitest';",
      "it('a',()=>{expect(1).toBe(1)});",
      "it('b',()=>{expect(1).toBe(1)});",
      "it('c',()=>{expect(1).toBe(1)});",
    ].join('\n');
    expect(judgeLint(noNeg, target).reason).toContain('没有任何反向断言');
  });

  it('resolveAuthorModel 回退链不变；authorPrecheck 仍从主脚本可用', () => {
    expect(resolveAuthorModel('RSI_AUTHOR_MODEL=file-model\nTRIAL_MODEL=550b', { RSI_AUTHOR_MODEL: 'env-model' } as NodeJS.ProcessEnv)).toBe('env-model');
    expect(resolveAuthorModel('RSI_AUTHOR_MODEL=file-model\nTRIAL_MODEL=550b', {} as NodeJS.ProcessEnv)).toBe('file-model');
    expect(resolveAuthorModel('TRIAL_MODEL=nvidia/foo', {} as NodeJS.ProcessEnv)).toBe('nvidia/foo');
    expect(resolveAuthorModel('', {} as NodeJS.ProcessEnv)).toBe('gpt-4o');
    expect(authorPrecheck({ id: 'x', targetFile: 'src/nope.ts', doneIds: [], archived: false, targetExists: false })).toEqual({
      ok: false,
      reason: '靶子不存在：src/nope.ts',
    });
  });

  it('静态接线：主脚本保留同名 re-export、函数体已移出；五个 lib 均 ≤300 行', () => {
    const main = readFileSync(path.join(SERVER, 'scripts', 'author-task.ts'), 'utf8');
    expect(main).toContain("export { authorPrompt } from './lib/author-prompt.js';");
    expect(main).toContain("export { judgeLint, exportsOf, schemaOf, compileCheck } from './lib/author-inspect.js';");
    expect(main).toContain("export { readProposals, resolveAuthorModel, askAuthor, extractBlocks, extractCode } from './lib/author-llm.js';");
    expect(main).toContain("export { authorPrecheck, collectPrecheck } from './lib/author-precheck.js';");
    expect(main).toContain("export { finalizeCandidate } from './lib/author-finalize.js';");
    expect(main).not.toContain('export function authorPrompt(');
    expect(main).not.toContain('export function judgeLint(');
    expect(main).not.toContain('async function finalizeCandidate(');
    expect(main).toContain('fileURLToPath(import.meta.url)');
    const libs = ['author-prompt.ts', 'author-inspect.ts', 'author-llm.ts', 'author-precheck.ts', 'author-finalize.ts'];
    for (const f of libs) {
      const src = readFileSync(path.join(SERVER, 'scripts', 'lib', f), 'utf8');
      expect(src.split('\n').length, f).toBeLessThanOrEqual(300);
    }
    expect(main.split('\n').length).toBeLessThanOrEqual(300);
  });
});
