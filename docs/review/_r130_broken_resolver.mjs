/**
 * R130-C2 破坏验证桩：把 args 一律退回 `path.resolve(cwd, arg)`（R129 修复前的行为）。
 * 用法：CODELENS_MCP_RESOLVER=docs/review/_r130_broken_resolver.mjs node docs/review/_r122_dogfood.mjs
 * 预期：exit 1（探针必须红，否则探针仍无判别力）。
 */
import path from 'node:path';

export function resolveServerEntryPaths(entry, baseCwd) {
  const cwd = entry.cwd ? path.resolve(baseCwd, entry.cwd) : baseCwd;
  return {
    command: entry.command,
    args: entry.args.map((a) => path.resolve(cwd, a)),
    env: entry.env,
    cwd,
  };
}
