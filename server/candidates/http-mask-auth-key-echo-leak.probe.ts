import { maskHeaders } from '../src/tools/builtin/http-request.outcome.js';

export async function runProbe(): Promise<void> {
  const ctx = { sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1, sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };
  let kind = 'ok';
  let message = '';
  let value = '';
  try {
    const r = maskHeaders({ 'x-auth-key': 'k' });
    value = String((r as Record<string, unknown>)['x-auth-key']);
  } catch (e) {
    kind = 'internal';
    message = String(e);
  }
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature, kind, ok: !premature,
    value,
    message: message.slice(0, 160),
  }));
  if (premature) process.exit(2);
}
runProbe();
