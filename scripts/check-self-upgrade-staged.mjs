#!/usr/bin/env node
/**
 * B-3 规则化排除：暂存区里不得出现 `.self-upgrade/` 路径。
 *
 * 背景：R9-RC-C1 事故目录——运行态产物（服务层审计 jsonl / checkpoint 源码副本 /
 * diag/sse/judge 调试日志）曾被误跟踪提交。这一步把「人工记得别 add `.self-upgrade/`」
 * 变成可执行规则：pre-commit hook 转发调用本脚本；未装 hook 的环境也可手动复跑。
 * 这是规则化的一步，不是人工习惯。
 *
 * 退出码：0 放行；1 命中并拦下（打印匹配清单与原因）。
 *
 * 用法：
 *   node scripts/check-self-upgrade-staged.mjs
 */
import { execFileSync } from 'node:child_process';

const PREFIX = '.self-upgrade/';

function stagedFiles() {
  try {
    return execFileSync('git', ['diff', '--cached', '--name-only'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .split('\n')
      .filter(Boolean);
  } catch (e) {
    // 非 git 仓库 / git 不可用：不阻断（CI 裸 checkout 等场景），放行并提示。
    console.warn('[check-self-upgrade-staged] 无法读取暂存区，跳过:', e?.message ?? e);
    return [];
  }
}

const matches = stagedFiles().filter((f) => f.startsWith(PREFIX));

if (matches.length > 0) {
  console.error(`[check-self-upgrade-staged] FAIL: 暂存区命中 \`${PREFIX}\` 运行态目录：`);
  for (const f of matches) console.error('  - ' + f);
  console.error(
    `原因：\`${PREFIX}\` 是 R9-RC-C1 事故目录（运行态产物不进版本控制）。` +
      '请 `git reset -- <path>` 移出暂存区；确需入库的治理文件请走单独评审，不要随业务提交。',
  );
  process.exit(1);
}

console.log(`[check-self-upgrade-staged] PASS: 暂存区无 \`${PREFIX}\` 路径。`);
process.exit(0);
