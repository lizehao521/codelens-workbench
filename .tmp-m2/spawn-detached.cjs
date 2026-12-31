// R133 临时启动器：以 detached 方式拉起 run-bg.cjs 并立刻返回（跑器自己落 rc/log）。
// 用法：node .tmp-m2/spawn-detached.cjs <tag> <spec.json>（cwd 相对仓库根）
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const [tag, specFile] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(path.resolve(specFile), 'utf8'));
const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(path.join(outDir, `${tag}.rc`), { force: true });
const child = spawn(process.execPath, [path.join(__dirname, 'run-bg.cjs'), tag, path.resolve(spec.cwd), '--', ...spec.args], {
  detached: true, stdio: 'ignore', windowsHide: true,
});
child.unref();
process.stdout.write(`spawned ${tag} pid=${child.pid}\n`);
