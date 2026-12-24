/**
 * R23-C2 判据 · 空审查不得全绿（空转假绿闸）。
 *
 * 诊断（方向一空转）：
 *   `ReviewService.review()` 当 scope 内没有任何可审文件（空目录 / 全是
 *   不支持的扩展名被 skip）时不抛错 → `allIssues=[]` → `computeCoverage([], dims, {})`
 *   把六个启用维度全标成「通过」。对比：`annotate` 与 `adversarialReview` 都有
 *   「无可用源码 → 400」。没审过 ≠ 审过且没问题。
 *
 * 判据：
 *   1) 目录里只有不支持的扩展名 → 抛错（不得产出「全通过」报告）；
 *   2) 空目录 → 抛错；
 *   3) 有可审文件时正常返回（不误伤）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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

const config = loadReviewConfig({});
let root: string;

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
  return { sandboxRoot: root, signal: new AbortController().signal, reportProgress: () => {} };
}

function dirReq(scope: string, dim: ReviewDimension = '语法正确性'): ReviewRequest {
  return {
    scope,
    granularity: '目录级',
    dimensions: dims(dim),
    severityThreshold: '建议',
    adversarial: null,
  };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'codelens-review-empty-'));
});

afterEach(() => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    /* noop */
  }
});

describe('R23-C2 · 空审查不得全绿', () => {
  it('目录只有不支持的扩展名（.md）→ 抛错，不得返回六维度全通过', async () => {
    mkdirSync(path.join(root, 'pkg'), { recursive: true });
    writeFileSync(path.join(root, 'pkg', 'notes.md'), '# hello\n');
    const svc = new ReviewService(stubRepo(), config);
    await expect(svc.review(dirReq('pkg'), ctx())).rejects.toThrow('TOOL_INVALID_ARGS');
  });

  it('空目录 → 抛错', async () => {
    mkdirSync(path.join(root, 'empty'), { recursive: true });
    const svc = new ReviewService(stubRepo(), config);
    await expect(svc.review(dirReq('empty'), ctx())).rejects.toThrow('TOOL_INVALID_ARGS');
  });

  it('有可审文件（.ts）→ 正常返回报告（不误伤）', async () => {
    mkdirSync(path.join(root, 'pkg'), { recursive: true });
    writeFileSync(path.join(root, 'pkg', 'ok.ts'), 'export const x = 1;\n');
    writeFileSync(path.join(root, 'pkg', 'notes.md'), '# hello\n');
    const svc = new ReviewService(stubRepo(), config);
    const result = await svc.review(dirReq('pkg'), ctx());
    expect(result.report.dimensionCoverage['语法正确性']).toBeDefined();
  });
});
