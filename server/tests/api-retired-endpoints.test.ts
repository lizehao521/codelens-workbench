/**
 * 批次 2.3「无消费者端点逐项处置」防回归判据：服务端 6 个无消费者端点已裁撤。
 *
 * 背景：anchors 3 端点（GET /api/v1/anchors、GET /api/v1/anchors/:slug、
 * DELETE /api/v1/anchors/session/:sessionId）、artifacts 2 端点（GET /api/v1/sessions/:sessionId/artifacts、
 * GET …/artifacts/:id）、checkpoints pin 1 端点（POST /api/v1/checkpoints/:id/pin）经裁决裁撤；
 * 对应 routes / controller / service / repository 已删除。注意：`CheckpointService.pin` 与
 * `CheckpointRepository.pin` 保留（供保留策略与 checkpoint-evidence 测试使用），只删 HTTP 端点。
 *
 * 本文件钉住五件事，防止已裁撤面被「顺手加回来」或把保留层误删光：
 *   a. 8 个已裁撤的 server/src 文件不存在（含 artifact.schema.ts）；
 *   b. 接线文件（routes/index.ts、runtime.ts、app.ts）不再引用 Anchor/Artifact 控制器与服务、不再挂 anchors 路由；
 *   c. pin 端点已撤且 CheckpointService.pin 保留；
 *   d. 正向锚（反「全删光」假绿）：sessions / plan 路由仍在、routes 目录不再列出 anchors/artifacts 路由；
 *   e. 错误码向后兼容：ARTIFACT_* 三码仍登记在 errors.ts；anchor 专用的 escapeRegExp 已移除。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/api-retired-endpoints.test.ts
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

const read = (rel: string): string => readFileSync(path.join(repoRoot, rel), 'utf8');

describe('批次 2.3 · 无消费者端点裁撤（防回归判据）', () => {
  it('a. 已裁撤文件均不存在：anchors/artifacts 的 routes/controller/service/repository', () => {
    const retired = [
      'server/src/routes/anchors.routes.ts',
      'server/src/controllers/anchor.controller.ts',
      'server/src/services/memory/anchor.service.ts',
      'server/src/services/memory/anchor.repository.ts',
      'server/src/routes/artifacts.routes.ts',
      'server/src/controllers/artifacts.controller.ts',
      'server/src/services/artifacts/artifact.service.ts',
      'server/src/validators/artifact.schema.ts',
    ];
    for (const rel of retired) {
      expect(existsSync(path.join(repoRoot, rel)), `${rel} 应已删除`).toBe(false);
    }
  });

  it('b. 接线清零：routes/index.ts、runtime.ts、app.ts 不含已裁撤符号与路由', () => {
    const forbidden = [
      'AnchorController',
      'ArtifactsController',
      'AnchorService',
      'ArtifactService',
      'createAnchorRoutes',
      'createArtifactsRoutes',
      '/anchors',
      'anchorController',
      'artifactsController',
    ];
    for (const rel of ['server/src/routes/index.ts', 'server/src/runtime.ts', 'server/src/app.ts']) {
      const src = read(rel);
      // 正向锚：文件非空，防止空文件导致否定断言恒真
      expect(src.length, `${rel} 非空`).toBeGreaterThan(0);
      for (const token of forbidden) {
        expect(src, `${rel} 不得再引用 ${token}`).not.toContain(token);
      }
    }
  });

  it('c. pin 端点已撤且服务层 pin 保留（保留策略不被误删）', () => {
    const routes = read('server/src/routes/checkpoints.routes.ts');
    const controller = read('server/src/controllers/checkpoints.controller.ts');
    const service = read('server/src/services/tx/checkpoint.service.ts');
    // 正向锚：路由/控制器/服务文件仍真实存在内容
    expect(routes).toContain('/checkpoints');
    expect(controller).toContain('class CheckpointsController');
    expect(routes).not.toContain('/pin');
    expect(controller).not.toContain('pin(req');
    expect(service).toContain('pin(id: string, pinned: boolean)');
  });

  it('d. 正向锚：sessions / plan 路由仍在，routes 目录不再列出 anchors/artifacts 路由', () => {
    const sessionsRoutes = read('server/src/routes/sessions.routes.ts');
    expect(sessionsRoutes).toContain('/sessions/:id/usage');
    expect(sessionsRoutes).toContain('/sessions/:id/export.md');

    const planRoutes = read('server/src/routes/plan.routes.ts');
    expect(planRoutes).toContain('/sessions/:sessionId/plans');
    expect(planRoutes).toContain('/plans/:planId');
    expect(planRoutes).toContain('/plans/:planId/status');

    const routeFiles = readdirSync(path.join(repoRoot, 'server/src/routes'));
    expect(routeFiles.length).toBeGreaterThan(0);
    expect(routeFiles).not.toContain('anchors.routes.ts');
    expect(routeFiles).not.toContain('artifacts.routes.ts');
  });

  it('e. 错误码向后兼容：errors.ts 仍登记 ARTIFACT_* 三码，且 anchor 专用的 escapeRegExp 已移除', () => {
    const errors = read('server/src/utils/errors.ts');
    expect(errors).toContain("ARTIFACT_NOT_FOUND: 'ARTIFACT_NOT_FOUND'");
    expect(errors).toContain("ARTIFACT_PATH_ESCAPE: 'ARTIFACT_PATH_ESCAPE'");
    expect(errors).toContain("ARTIFACT_TOO_LARGE: 'ARTIFACT_TOO_LARGE'");
    // anchor.repository 删除后 escapeRegExp 无生产调用方，已从 regex-safety.ts 移除（防死导出回归）
    const regexSafety = read('server/src/utils/regex-safety.ts');
    expect(regexSafety).toContain('checkRegexPattern');
    expect(regexSafety).not.toContain('escapeRegExp');
  });
});
