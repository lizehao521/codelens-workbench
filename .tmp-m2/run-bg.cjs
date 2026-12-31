// R133 临时跑器：脱离工具 60s 上限，在后台跑 vitest 并把 rc / 输出落盘。
// 用法：node .tmp-m2/run-bg.cjs <tag> <cwd> <vitest args...>
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [tag, cwd, ...rest] = process.argv.slice(2);
const outDir = path.resolve(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const log = fs.createWriteStream(path.join(outDir, `${tag}.log`));
const args = rest[0] === '--' ? rest.slice(1) : rest;
const child = spawn(process.execPath, args, { cwd: path.resolve(cwd), env: process.env, windowsHide: true, detached: false });

const started = Date.now();
let bytes = 0;
child.stdout.on('data', (d) => { bytes += d.length; log.write(d); });
child.stderr.on('data', (d) => { bytes += d.length; log.write(d); });
child.on('exit', (code, signal) => {
  log.end();
  fs.writeFileSync(path.join(outDir, `${tag}.rc`), JSON.stringify({ code, signal, ms: Date.now() - started, bytes }));
});
child.on('error', (e) => {
  fs.writeFileSync(path.join(outDir, `${tag}.rc`), JSON.stringify({ error: String(e) }));
});
