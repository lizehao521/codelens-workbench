/** Build info: git commit and build hash for /api/health. */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BUILD_INFO_PATH = join(__dirname, '..', '..', 'dist', 'build-info.json');

interface BuildInfo {
  gitCommit: string;
  buildHash: string;
}

/**
 * 已解析的构建信息缓存。三态：
 * `undefined` = 还没读过；`null` = 读过但没有可用文件；对象 = 命中。
 * 用一个变量同时表达「读没读过」和「读到什么」，避免每次调用都 stat + parse 一遍。
 */
let cachedFileInfo: BuildInfo | null | undefined;
let cachedGitCommit: string | undefined;
let cachedBuildHash: string | undefined;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * 读取 `dist/build-info.json`。
 *
 * 返回 `null` 有三种原因（文件不存在 / 读失败 / 内容畸形），它们对调用方是同一件事：
 * 「没有权威读数，走运行时兜底」。但**内容畸形必须被识别**：此前直接
 * `JSON.parse(content)` 断言成 `BuildInfo`，`{"gitCommit":123}` 会以类型谎报的形式
 * 流进 `/api/health`，前端拿到数字却当成字符串用。
 */
function loadBuildInfo(): BuildInfo | null {
  if (cachedFileInfo !== undefined) return cachedFileInfo;
  let parsed: BuildInfo | null = null;
  try {
    if (existsSync(BUILD_INFO_PATH)) {
      const raw: unknown = JSON.parse(readFileSync(BUILD_INFO_PATH, 'utf8'));
      if (raw !== null && typeof raw === 'object') {
        const record = raw as Record<string, unknown>;
        if (isNonEmptyString(record.gitCommit) || isNonEmptyString(record.buildHash)) {
          parsed = {
            gitCommit: isNonEmptyString(record.gitCommit) ? record.gitCommit : '',
            buildHash: isNonEmptyString(record.buildHash) ? record.buildHash : '',
          };
        }
      }
    }
  } catch (err) {
    // 读失败/解析失败：都落到运行时兜底，不抛给健康检查。
    console.debug('[build-info] 读取 build-info.json 失败，按无构建信息处理:', err instanceof Error ? err.message : String(err));
  }
  cachedFileInfo = parsed;
  return parsed;
}

/**
 * Get short git commit hash (7 chars).
 *
 * 兜底用 `spawnSync` 读 `git rev-parse`，两个约束：
 *   1. `shell: false` —— 参数虽是字面量，但 `shell: true` 会把「下一次顺手传变量」
 *      变成命令注入；安全默认值必须是 false。
 *   2. 结果缓存（含 `'unknown'`）—— 这是**同步阻塞**调用，放在请求路径上最坏阻塞 5s；
 *      读不到也缓存，避免每次 /api/health 都重试一遍注定失败的 git。
 */
export function getGitCommit(): string {
  if (cachedGitCommit !== undefined) return cachedGitCommit;

  const buildInfo = loadBuildInfo();
  if (buildInfo && buildInfo.gitCommit) {
    cachedGitCommit = buildInfo.gitCommit;
    return cachedGitCommit;
  }

  try {
    const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    // spawnSync 对「命令不存在」不抛错，而是把错误放进 result.error；两者都要判。
    if (!result.error && result.status === 0 && typeof result.stdout === 'string') {
      const commit = result.stdout.trim();
      if (commit.length > 0) {
        cachedGitCommit = commit;
        return commit;
      }
    }
  } catch (err) {
    // 兜底路径失败：落 'unknown' 并缓存，不再重试。
    console.debug('[build-info] git 探测失败，落 unknown:', err instanceof Error ? err.message : String(err));
  }

  cachedGitCommit = 'unknown';
  return cachedGitCommit;
}

/** Get build hash (short git commit + timestamp). 无构建产物时退化为 git commit。 */
export function getBuildHash(): string {
  if (cachedBuildHash !== undefined) return cachedBuildHash;

  const buildInfo = loadBuildInfo();
  if (buildInfo && buildInfo.buildHash) {
    cachedBuildHash = buildInfo.buildHash;
    return cachedBuildHash;
  }

  cachedBuildHash = getGitCommit();
  return cachedBuildHash;
}

/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：/api/health 的 gitCommit/buildHash 读数必须来自构建产物或 git，
 *           且在两者都不可用时稳定降级为 'unknown'（不得抛错、不得每次重试）。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/health.controller.test.ts
 * 预期结果：3/3 通过。人为破坏 dist/build-info.json（写 `{"gitCommit":123}`）时，
 *           读数应回落 git 兜底或 'unknown'，**不应**把数字当字符串返回。
 */