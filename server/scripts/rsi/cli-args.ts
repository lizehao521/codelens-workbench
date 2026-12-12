/**
 * RSI CLI 参数解析
 */

import type { TaskMode } from './types.js';

export interface ParsedArgs {
  target: number;
  mode: TaskMode;
  sessionId: string | null;
  onlyIdx: number | null;
  probeCodeMode: boolean;
}

/**
 * 解析 CLI 参数
 */
export function parseArgs(): ParsedArgs {
  const target = Math.max(2, parseInt(process.argv[2] || '12', 10));
  const depthMode = process.argv.includes('--depth');
  const forgeMode = process.argv.includes('--forge');
  const codeMode = process.argv.includes('--code');
  const proposeMode = process.argv.includes('--propose');
  const autoMode = process.argv.includes('--auto');
  const selfMode = process.argv.includes('--self') || depthMode;
  const probeCodeMode = process.argv.includes('--probe=code');

  let mode: TaskMode = 'demo';
  if (proposeMode) mode = 'propose';
  else if (autoMode) mode = 'auto';
  else if (codeMode) mode = 'code';
  else if (forgeMode) mode = 'forge';
  else if (depthMode) mode = 'depth';
  else if (selfMode) mode = 'self';

  const sessionArg = process.argv.find((a) => a.startsWith('--session='));
  const sessionId = sessionArg ? sessionArg.split('=')[1] || null : null;

  const onlyArg = process.argv.find((a) => /^--only=\d+$/.test(a));
  const onlyIdx = onlyArg ? Number(onlyArg.split('=')[1]) : null;

  return { target, mode, sessionId, onlyIdx, probeCodeMode };
}
