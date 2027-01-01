/**
 * task-self-upgrade 构造器拆分接线判据（R148-T3-C2 · attribution=human）：
 *  - 7 个任务书构造器拆到 scripts/lib/task-builders-{codecheck,fs}.ts 后，输出文本与拆分前逐字节一致；
 *  - 用隔离夹具目录锁住 7 份输出指纹（characterization 基线）；
 *  - buildTask 的 TARGET 改为参数传入：换目标名，任务书随之变化并读对应文件。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTask, buildCodeCheckTask, buildCodeCheckFixTask } from '../../scripts/lib/task-builders-codecheck.js';
import {
  buildCodeCheckColumnTask,
  buildFsReplaceTask,
  buildFsReplaceFixTask,
  buildTestRunScaffoldTask,
} from '../../scripts/lib/task-builders-fs.js';

const FIXTURES: Record<string, string> = {
  'src/services/tools/observation-render.ts': '// fixture observation-render\nexport const OR = 1;\n',
  'src/tools/builtin/index.ts': '// fixture index\nexport const registry = [];\n',
  'src/tools/builtin/uuid-generate.tool.ts': '// fixture uuid\nexport const uuid = 1;\n',
  'src/tools/builtin/code-check.tool.ts': '// fixture code-check\nexport const cc = 1;\n',
  'src/tools/builtin/fs-write.tool.ts': '// fixture fs-write\nexport const fw = 1;\n',
  'src/custom/x.ts': '// fixture custom-x\nexport const X = 1;\n',
};

const sha16 = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

let tmp = '';
let origCwd = '';

beforeAll(() => {
  origCwd = process.cwd();
  tmp = mkdtempSync(path.join(os.tmpdir(), 'codelens-taskbuilders-'));
  for (const [rel, content] of Object.entries(FIXTURES)) {
    const abs = path.join(tmp, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  process.chdir(tmp);
});

afterAll(() => {
  if (origCwd) process.chdir(origCwd);
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe('task-self-upgrade 构造器拆分（R148-T3-C2）', () => {
  it('7 个构造器在夹具 cwd 下输出指纹与拆分前一致', () => {
    expect(sha16(buildTask('src/services/tools/observation-render.ts'))).toBe('4c3dfa485a14f738');
    expect(sha16(buildCodeCheckTask())).toBe('9c9cefa1373314dc');
    expect(sha16(buildCodeCheckFixTask())).toBe('04e603b02a9cba3e');
    expect(sha16(buildCodeCheckColumnTask())).toBe('df473c1ff553809b');
    expect(sha16(buildFsReplaceTask())).toBe('6f2d3cfa25a1e692');
    expect(sha16(buildFsReplaceFixTask())).toBe('adf558974a7c1bfb');
    expect(sha16(buildTestRunScaffoldTask())).toBe('45010175b48abfaa');
  });

  it('buildTask 的 TARGET 改为参数传入：换目标名读对应文件并写进任务书', () => {
    const out = buildTask('src/custom/x.ts');
    expect(out).toContain('src/custom/x.ts');
    expect(out).toContain('// fixture custom-x');
  });

  it('buildTestRunScaffoldTask 读到 cwd 下的工具注册表', () => {
    expect(buildTestRunScaffoldTask()).toContain('export const registry = [];');
  });
});
