/**
 * MCP 能力探测（tools / resources / prompts）——从 manager 里独立出来的纯探测逻辑。
 *
 * 为什么必须读 capability 声明再调：此前无条件调 listResources/listPrompts，
 * SDK 每次都打一条「called but server does not advertise ... capability」告警；
 * 心跳/重连一密集就把日志刷满（实测每秒数条），把真正的故障信息埋掉。
 *
 * 每次探测都单独 try：某一类能力失败只把该项记 false，不影响其余项与连接本身。
 */
import type { Client } from '@modelcontextprotocol/client';
import type { McpCapabilities } from './mcp-manager.service.js';

export async function detectCapabilities(client: Client): Promise<McpCapabilities> {
  const caps: McpCapabilities = { tools: false, resources: false, prompts: false };
  const advertised = client.getServerCapabilities?.() ?? undefined;
  try {
    await client.listTools();
    caps.tools = true;
  } catch (err) {
    // 单类能力探测失败只把该项记 false，不影响其余项与连接本身；留痕说明探测失败原因。
    console.warn('[mcp] 能力探测 tools 失败，按不可用处理:', err instanceof Error ? err.message : err);
  }
  if (advertised?.resources !== undefined) {
    try {
      await client.listResources();
      caps.resources = true;
    } catch (err) {
      console.warn('[mcp] 能力探测 resources 失败，按不可用处理:', err instanceof Error ? err.message : err);
    }
  }
  if (advertised?.prompts !== undefined) {
    try {
      await client.listPrompts();
      caps.prompts = true;
    } catch (err) {
      console.warn('[mcp] 能力探测 prompts 失败，按不可用处理:', err instanceof Error ? err.message : err);
    }
  }
  return caps;
}
