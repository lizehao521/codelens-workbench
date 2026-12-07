/** Build info: git commit and build hash for /api/health. */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BUILD_INFO_PATH = join(__dirname, '..', '..', 'dist', 'build-info.json');

let cachedGitCommit: string | undefined;
let cachedBuildHash: string | undefined;

function loadBuildInfo(): { gitCommit: string; buildHash: string } | null {
  try {
    if (existsSync(BUILD_INFO_PATH)) {
      const content = readFileSync(BUILD_INFO_PATH, 'utf8');
      return JSON.parse(content);
    }
  } catch {
    // ignore
  }
  return null;
}

/** Get short git commit hash (7 chars). */
export function getGitCommit(): string {
  if (cachedGitCommit !== undefined) return cachedGitCommit;
  
  const buildInfo = loadBuildInfo();
  if (buildInfo && buildInfo.gitCommit) {
    cachedGitCommit = buildInfo.gitCommit;
    return cachedGitCommit;
  }
  
  // Fallback: try git command at runtime
  try {
    const { spawnSync } = require('node:child_process');
    const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
      shell: true,
      encoding: 'utf8',
      timeout: 5000,
    });
    if (result.status === 0 && result.stdout && typeof result.stdout === 'string') {
      const commit = result.stdout.trim();
      cachedGitCommit = commit;
      return commit;
    }
  } catch {
    // ignore
  }
  
  cachedGitCommit = 'unknown';
  return cachedGitCommit;
}

/** Get build hash (short git commit + timestamp). */
export function getBuildHash(): string {
  if (cachedBuildHash !== undefined) return cachedBuildHash;
  
  const buildInfo = loadBuildInfo();
  if (buildInfo && buildInfo.buildHash) {
    cachedBuildHash = buildInfo.buildHash;
    return cachedBuildHash;
  }
  
  // Fallback: same as git commit
  cachedBuildHash = getGitCommit();
  return cachedBuildHash;
}

/** Reset cache (for testing). */
export function resetBuildInfoCache(): void {
  cachedGitCommit = undefined;
  cachedBuildHash = undefined;
}