/**
 * 批次 2.1「插件二选一」防回归判据：服务端插件 API 已裁撤。
 *
 * 背景：`/api/v1/plugins` 路由组、`PluginsController`、`server/config/plugins.json` 已于
 * 批次 2.1 整体删除；插件能力的唯一实现收敛到客户端 `client/src/plugins/`
 * （localStorage store + `validatePlugin`）。本文件钉住四件事，防止服务端插件面被「顺手加回来」：
 *   1. 已裁撤的文件（routes / controller / config）不存在；
 *   2. 接线文件（routes/index.ts、runtime.ts、app.ts）不再引用 PluginsController / plugins.routes / `/plugins`；
 *   3. manifest 校验唯一实现是 client/src/plugins/types.ts 的 validatePlugin，server/src 不得复制第二份；
 *   4. openapi 契约不再收录 /api/v1/plugins 路径与 UiPluginView schema。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plugins-api-retired.test.ts
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const serverSrc = path.join(repoRoot, 'server', 'src');

function walkTs(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTs(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('批次 2.1 · 服务端插件 API 已裁撤（防回归判据）', () => {
  it('已裁撤文件均不存在：plugins.routes.ts / plugins.controller.ts / server/config/plugins.json', () => {
    expect(existsSync(path.join(repoRoot, 'server/src/routes/plugins.routes.ts'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'server/src/controllers/plugins.controller.ts'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'server/config/plugins.json'))).toBe(false);
  });

  it('接线清零：routes/index.ts、runtime.ts、app.ts 不再引用 PluginsController / plugins.routes / /plugins', () => {
    for (const rel of ['server/src/routes/index.ts', 'server/src/runtime.ts', 'server/src/app.ts']) {
      const src = readFileSync(path.join(repoRoot, rel), 'utf8');
      expect(src, `${rel} 不得再引用 PluginsController`).not.toContain('PluginsController');
      expect(src, `${rel} 不得再引用 plugins.routes`).not.toContain('plugins.routes');
      expect(src, `${rel} 不得再挂 /plugins 路由`).not.toContain('/plugins');
    }
  });

  it('唯一实现：client/src/plugins/types.ts 导出 validatePlugin，server/src 无任何副本定义', () => {
    const clientTypes = path.join(repoRoot, 'client/src/plugins/types.ts');
    expect(existsSync(clientTypes)).toBe(true);
    expect(readFileSync(clientTypes, 'utf8')).toContain('export function validatePlugin');

    const serverFiles = walkTs(serverSrc);
    // 反恒真：扫描面非空（walkTs 失效返回空数组时不得假绿）
    expect(serverFiles.length, 'server/src 扫描面非空').toBeGreaterThan(0);
    const offenders = serverFiles
      .filter((file) => /\bvalidatePlugin\b/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(repoRoot, file));
    expect(offenders, `server/src 不得复制或引用 validatePlugin：\n${offenders.join('\n')}`).toEqual([]);
  });

  it('openapi 不再收录：docs/agent/openapi.yaml 不含 /api/v1/plugins 与 UiPluginView', () => {
    const openapi = readFileSync(path.join(repoRoot, 'docs/agent/openapi.yaml'), 'utf8');
    // 正向锚点：防止文件被清空/截断时否定断言恒真
    expect(openapi).toContain('openapi:');
    expect(openapi).toContain('paths:');
    expect(openapi).toContain('/api/health');
    expect(openapi).not.toContain('/api/v1/plugins');
    expect(openapi).not.toContain('UiPluginView');
  });
});
