import { hasAmbiguousAlternation } from '../src/utils/regex-alternation.js';

export async function runProbe(): Promise<void> {
  let kind: string;
  let ok: boolean;
  let reachedBehavior: boolean;
  let message: string;
  try {
    const result = hasAmbiguousAlternation('(a{2}|ab)+');
    kind = 'ok';
    ok = true;
    reachedBehavior = true;
    message = '';
    void result;
  } catch (e) {
    kind = 'internal';
    ok = false;
    reachedBehavior = false;
    message = String(e).slice(0, 160);
  }
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature, kind, ok,
    message,
  }));
  if (premature) process.exit(2);
}
runProbe();
