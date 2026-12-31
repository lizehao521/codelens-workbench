/** R132-C3 破坏桩：路径解析/分类正确，但 spawn 接线被摘掉（直接返回原 config）。
 * 预期：CODELENS_MCP_RESOLVER=docs/review/_r132_broken_wiring.mjs node docs/review/_r122_dogfood.mjs → FAIL。
 */
import { resolveServerEntryPaths, classifyMcpArg } from '../../server/src/services/mcp/mcp-path-discipline.ts';
export { resolveServerEntryPaths, classifyMcpArg };

export function resolveSpawnEntry(config, scrubEnv, parentEnv = {}, baseCwd = '') {
  return {
    command: config.command,
    args: config.args,
    env: { ...scrubEnv(parentEnv), ...config.env },
    cwd: config.cwd ?? baseCwd,
  };
}
