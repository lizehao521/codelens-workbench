import { describe, expect, it } from 'vitest';
import { sysExecTool } from '../src/tools/builtin/sys-exec.tool.js';
import type { ToolExecutionContext } from '../src/types/tool.js';

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; }
}
async function waitPidGone(pid: number): Promise<boolean> {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isAlive(pid);
}

describe('sys.exec · abort before spawn', () => {
  it('kills the child once spawn assigns its PID', { timeout: 30_000 }, async () => {
    const controller = new AbortController();
    controller.abort();
    const ctx: ToolExecutionContext = {
      sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
      sandboxRoot: process.cwd(), signal: controller.signal, reportProgress: () => {},
    };
    const result = await sysExecTool.handler(
      { command: 'node', args: ['-e', 'setTimeout(() => {}, 60000)'] }, ctx,
    );
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('TOOL_ABORTED');
    const pid = result.data?.pid;
    expect(typeof pid).toBe('number');
    expect(await waitPidGone(pid as number)).toBe(true);
  });
});
