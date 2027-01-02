import { stripCrossOriginCredentials } from '../src/utils/redirect-headers.js';

export async function runProbe(): Promise<void> {
  let ok = true;
  let value: Record<string, string> = {};
  let error: { kind: string; message: string } | undefined;

  try {
    value = stripCrossOriginCredentials(
      { 'X-Auth-Key': 'probe-secret', Accept: 'application/json' },
      new URL('https://origin.example.test/start'),
      new URL('https://target.example.test/next'),
    );
  } catch (err) {
    ok = false;
    error = {
      kind: 'internal',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  const kind = error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  const leaked = Object.keys(value).some((key) => key.toLowerCase() === 'x-auth-key');

  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok,
    message: String(
      error?.message ?? `cross-origin X-Auth-Key ${leaked ? 'retained' : 'stripped'}`,
    ).slice(0, 160),
  }));

  if (premature) process.exit(2);
}

runProbe();
