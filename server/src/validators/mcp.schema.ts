/** MCP endpoint validation (spec 3.3.16-3.3.21). P1 feature; routes are wired. */

import { z } from 'zod';
import { isAllowedMcpCommand } from './mcp-command.js';

// command 的 shell 元字符拒绝 + 解释器/LOLBin 拒绝 + 运行时白名单，见 mcp-command.ts。
// 子串命中即拒 + 显式无害词白名单：安全优先，宁可误杀，不可放行。
// 旧版用 (^|[_-])...($|[_-]) 边界匹配，导致 SECRETKEY / mytoken / GH_TOKEN123 /
// COOKIEVAL 等无分隔符键名被放行，密钥可明文落盘 mcp-servers.json。
const SENSITIVE_ENV_KEY_RE = /api[_-]?key|token|secret|password|authorization|cookie/i;
const HARMLESS_KEY_ALLOWLIST = /^(TOKENIZERS_PARALLELISM)$/i;
const isSensitiveEnvKey = (key: string): boolean =>
  SENSITIVE_ENV_KEY_RE.test(key) && !HARMLESS_KEY_ALLOWLIST.test(key);

/**
 * env 键名拒密：Create 与 Patch 必须共用同一条规则。
 * 分开写会让 PATCH 成为旁路（Create 拒 apiKey，PATCH 却能写入同名键，
 * 密钥以明文落进 mcp-servers.json）。
 */
const mcpEnvSchema = z
  .record(z.string(), z.string().max(512))
  .refine((env) => Object.keys(env).every((key) => !isSensitiveEnvKey(key)), {
    message: 'env 键名不得包含 apiKey/token/secret/password/authorization/cookie',
  });

export const CreateMcpServerSchema = z
  .object({
    name: z.string().min(1).max(64),
    command: z
      .string()
      .min(1)
      .max(256)
      .superRefine((command, ctx) => {
        const verdict = isAllowedMcpCommand(command);
        if (!verdict.ok) ctx.addIssue({ code: 'custom', message: verdict.reason });
      }),
    args: z.array(z.string().max(512)).max(32).default([]),
    env: mcpEnvSchema.default({}),
    cwd: z.string().max(512).optional(),
  })
  .strict();

export const PatchMcpServerSchema = z
  .object({
    name: z.string().min(1).max(64).optional(),
    command: z
      .string()
      .min(1)
      .max(256)
      .superRefine((command, ctx) => {
        const verdict = isAllowedMcpCommand(command);
        if (!verdict.ok) ctx.addIssue({ code: 'custom', message: verdict.reason });
      })
      .optional(),
    args: z.array(z.string().max(512)).max(32).optional(),
    // 必须与 Create 同规则：PATCH 是第二个写入口，不能成为拒密旁路。
    env: mcpEnvSchema.optional(),
    cwd: z.string().max(512).optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.command !== undefined ||
      value.args !== undefined ||
      value.env !== undefined ||
      value.cwd !== undefined ||
      value.enabled !== undefined,
    { message: '至少提供一个字段' },
  );

export const McpServerIdParamSchema = z.object({
  id: z.string().min(1).max(64),
});
