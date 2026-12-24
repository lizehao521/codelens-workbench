/**
 * R23-C1 判据 · code-review 类型安全缓存不得跨审查调用陈旧。
 *
 * 诊断（方向一空转 / 方向二裸奔）：
 *   `dimension-checkers/type-safety.checker.ts` 的 `typeSafetyCache` 是模块级 Map，
 *   只按项目根索引、无 TTL；`clearTypeSafetyCache` 全仓 0 调用（本轮 `--refs` 实测只有定义处）。
 *   同一 server 进程里第二次 `code.review` 复用第一次的 tsc 诊断：
 *   修复后仍报阻塞（假红）、新引入的类型错看不到（假绿）。
 *
 * 判据：同一项目两次审查（第一次有类型错 → 修好后再审）第二次必须是新鲜的绿。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ReviewService } from '../../src/services/code-review/review.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { ReportRepository } from '../../src/services/code-review/report.repository.js';
import type {
  ReviewDimension,
  ReviewExecutionContext,
  ReviewRequest,
} from '../../src/services/code-review/types.js';

const ROOT = process.cwd();
const config = loadReviewConfig({});
let proj: string;

function stubRepo(): ReportRepository {
  return {
    saveReport: async (report: { reportId: string }) => report.reportId,
  } as unknown as ReportRepository;
}

function dims(only: ReviewDimension): Record<ReviewDimension, boolean> {
  const out: Record<ReviewDimension, boolean> = {
    语法正确性: false,
    类型安全: false,
    代码风格: false,
    安全模式: false,
    死代码: false,
    圈复杂度: false,
  };
  out[only] = true;
  return out;
}

function ctx(): ReviewExecutionContext {
  return { sandboxRoot: proj, signal: new AbortController().signal, reportProgress: () => {} };
}

function req(): ReviewRequest {
  return {
    scope: 'bad.ts',
    granularity: '文件级',
    dimensions: dims('类型安全'),
    severityThreshold: '建议',
    adversarial: null,
  };
}

beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'codelens-review-fresh-'));
  mkdirSync(path.join(proj, 'node_modules'), { recursive: true });
  symlinkSync(
    path.join(ROOT, 'node_modules', 'typescript'),
    path.join(proj, 'node_modules', 'typescript'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  writeFileSync(
    path.join(proj, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', noEmit: true, strict: true, types: [] },
      include: ['bad.ts'],
    }),
  );
  writeFileSync(path.join(proj, 'bad.ts'), 'const n: number = "not a number";\nexport { n };\n');
});

afterEach(() => {
  try {
    rmSync(proj, { recursive: true, force: true });
  } catch {
    /* noop */
  }
});

describe('R23-C1 · code-review 类型安全结果跨审查刷新', () => {
  it('修复后第二次审查不再返回陈旧阻塞（缓存必须随审查边界失效）', async () => {
    const svc = new ReviewService(stubRepo(), config);
    const first = await svc.review(req(), ctx());
    expect(
      first.report.issues.some((i) => i.dimension === '类型安全' && i.severity === '阻塞'),
      '第一次应报类型错误（前置：tsc 真的跑了）',
    ).toBe(true);

    // 修复文件后，同一项目根再审查一次
    writeFileSync(path.join(proj, 'bad.ts'), 'const n: number = 42;\nexport { n };\n');
    const second = await svc.review(req(), ctx());
    expect(
      second.report.issues.filter((i) => i.dimension === '类型安全'),
      '修好后再审必须为绿（陈旧缓存 = 假红/假绿）',
    ).toEqual([]);
  }, 120_000);
});
