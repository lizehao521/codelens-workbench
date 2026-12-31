#!/usr/bin/env node
// CodeLens npm/npx 薄 shim（由 scripts/env-autosetup.mjs 复制到 ~/.codelens/bin；本机无 npm 时补齐测试/脚本所需子集）。
// 覆盖：npm --version / npm run <script> / npm test|start / npx --version / npx <local-bin> [args...]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const [tool, ...args] = process.argv.slice(2);
const VERSION = '10.9.0-codelens-shim';
function done(status) { process.exit(typeof status === 'number' ? status : 1); }
function run(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { stdio: 'inherit', ...opts });
  done(r.status);
}
function findLocalBin(name) {
  let dir = process.cwd();
  for (;;) {
    const hit = [
      path.join(dir, 'node_modules', '.bin', name + '.cmd'),
      path.join(dir, 'node_modules', '.bin', name),
    ].find((p) => existsSync(p));
    if (hit) return hit;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

if (tool === 'npm') {
  const [first, second] = args;
  if (first === undefined || first === '--version' || first === '-v') { process.stdout.write(VERSION + '\n'); done(0); }
  const name = first === 'run' ? second : first;
  let pkg;
  try { pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')); } catch { pkg = null; }
  const script = pkg && pkg.scripts && pkg.scripts[name];
  if (!script) { process.stderr.write('npm ERR! Missing script: "' + String(name) + '"\n'); done(1); }
  const r = spawnSync(script, { shell: true, stdio: 'inherit' });
  done(r.status);
}

if (tool === 'npx') {
  const idx = args.findIndex((a) => !a.startsWith('-'));
  if (idx < 0) { process.stdout.write(VERSION + '\n'); done(0); }
  const name = args[idx];
  const rest = args.slice(idx + 1);
  const bin = findLocalBin(name);
  if (!bin) { process.stderr.write('npx: 本地未找到可执行文件 ' + name + '（离线 shim 不联网拉取）\n'); done(1); }
  run(bin, rest, { shell: process.platform === 'win32' });
}
process.stderr.write('codelens-pm-shim: 仅支持 npm / npx\n');
done(1);
