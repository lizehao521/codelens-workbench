/**
 * Smoke harness input generation: minimal valid input per tool schema.
 */

import type { ToolDefinition } from '../src/types/tool.js';

/** Expected error kinds for tools that are expected to fail with minimal input. */
export const EXPECTED_ERROR_KINDS: Record<string, string[]> = {
  'fs.write': ['invalid_args', 'security', 'not_found'],
  'fs.read': ['not_found', 'invalid_args'],
  'fs.list': ['not_found', 'invalid_args'],
  'fs.glob': ['not_found', 'invalid_args'],
  'sys.exec': ['invalid_args', 'security', 'not_found'],
  'tool.forge': ['invalid_args', 'not_found'],
  'web.search': ['network', 'upstream', 'invalid_args'],
  'eval.run': ['invalid_args', 'not_found'],
  'eval.propose': ['invalid_args'],
  'code.check': ['not_found', 'invalid_args'],
  'test.run': ['not_found', 'invalid_args'],
  'type.check': ['not_found', 'invalid_args'],
  'code.search': ['not_found', 'invalid_args'],
  'agent.verify': ['invalid_args', 'not_found'],
  'rsi.exec': ['invalid_args', 'not_found', 'security'],
  'fullstack.adapt': ['invalid_args', 'not_found', 'upstream'],
  'page.design': ['invalid_args', 'not_found', 'upstream'],
  'merge.adapt': ['invalid_args', 'not_found', 'internal', 'upstream'],
  'post.sync.verify': ['invalid_args', 'not_found', 'upstream'],
  'code.review': ['not_found', 'invalid_args', 'upstream'],
  'code.annotate': ['not_found', 'invalid_args', 'upstream'],
  'code.merge': ['not_found', 'invalid_args', 'internal', 'upstream'],
  'http.request': ['security', 'network', 'upstream', 'invalid_args'],
};

/** Generate minimal valid input for a tool based on its inputSchema. */
export function generateMinimalInput(tool: ToolDefinition): Record<string, unknown> {
  const schema = tool.inputSchema;
  const input: Record<string, unknown> = {};

  if (!schema.properties) return input;

  for (const [key, prop] of Object.entries(schema.properties)) {
    const required = schema.required?.includes(key) ?? false;
    if (!required) continue;

    const p = prop as Record<string, unknown>;
    const type = p.type as string;

    switch (type) {
      case 'string':
        input[key] = stringDefault(key, p);
        break;
      case 'number':
        input[key] = numberDefault(p);
        break;
      case 'boolean':
        input[key] = false;
        break;
      case 'object':
        input[key] = {};
        break;
      case 'array':
        input[key] = [];
        break;
      default:
        input[key] = 'test';
    }
  }
  return input;
}

function stringDefault(key: string, p: Record<string, unknown>): string {
  if (p.enum && Array.isArray(p.enum) && p.enum.length > 0) return String(p.enum[0]);
  if (p.format === 'uuid') return '00000000-0000-0000-0000-000000000000';
  if (key === 'path' || key === 'file') return 'test.txt';
  if (key === 'url') return 'http://localhost:12345';
  if (key === 'expression') return '1+1';
  if (key === 'pattern') return 'test';
  if (key === 'input') return '{}';
  if (key === 'operation') return 'create';
  if (key === 'format') return 'pretty';
  if (key === 'method') return 'GET';
  return 'test';
}

function numberDefault(p: Record<string, unknown>): number {
  if (p.minimum !== undefined) return Number(p.minimum);
  if (p.maximum !== undefined) return Math.min(Number(p.maximum), 1);
  return 1;
}