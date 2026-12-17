#!/usr/bin/env node
/**
 * Build hash generator: injects git revision + timestamp into dist/build-info.json
 * Called during server build process.
 */

import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SERVER_DIST = join(ROOT, 'server', 'dist');
const BUILD_INFO_PATH = join(SERVER_DIST, 'build-info.json');

function getGitCommit() {
  // 容器构建（无 .git）由 CI 通过 build-arg 注入完整 SHA；本地构建回退 git rev-parse
  if (process.env.GIT_COMMIT && process.env.GIT_COMMIT.trim()) {
    return process.env.GIT_COMMIT.trim().slice(0, 7);
  }
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  });
  if (result.status === 0 && result.stdout) {
    return result.stdout.trim();
  }
  return 'unknown';
}

function getTimestamp() {
  return new Date().toISOString();
}

function main() {
  const gitCommit = getGitCommit();
  const timestamp = getTimestamp();
  const buildHash = `${gitCommit}-${Date.now()}`;

  const buildInfo = {
    gitCommit,
    buildHash,
    timestamp,
  };

  // Ensure dist directory exists
  if (!existsSync(SERVER_DIST)) {
    mkdirSync(SERVER_DIST, { recursive: true });
  }

  writeFileSync(BUILD_INFO_PATH, JSON.stringify(buildInfo, null, 2), 'utf8');
  console.log(`[build-hash] Written ${BUILD_INFO_PATH}:`, buildInfo);
}

main();