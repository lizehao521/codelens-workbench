/**
 * 跨平台 krsi 构建 + 对抗一致性套件入口。
 *
 * 取代原先写在 package.json 里的：
 *   go build -C krsi -o /tmp/krsi . && node --import tsx scripts/krsi-conformance.ts
 * 两个 Windows 问题：/tmp/krsi 是 POSIX 路径；产物没有 .exe 后缀，spawn 会 ENOENT，
 * 于是四态判决一律落成 verdict=error。
 *
 * Go 解析顺序：GO_BIN 环境变量 → PATH 中的 go → 常见安装位置（含 ~/sdk/go）。
 * 产物写到 os.tmpdir()，不进仓库；通过 KRSI_BIN_PATH 注入给 conformance 与 bridge。
 *
 * G2 三态（NEW20）：
 *   宽松（默认）  环境不可用 → `KRSI_RESULT=SKIP` + exit 0，回执 skipped=true，不算通过；
 *   严格（KRSI_STRICT=1 或 --strict）环境不可用 → `KRSI_RESULT=FAIL` + exit 1，CI 必须红。
 * 代码/编译/一致性失败永远 exit 非 0，绝不伪装成 SKIP。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const goExe = isWin ? 'go.exe' : 'go';
const strict = process.env.KRSI_STRICT === '1' || process.argv.includes('--strict');

function unavailable(reason, detail) {
  console.error(`[krsi] ${detail}`);
  if (strict) {
    console.log(`KRSI_RESULT=FAIL reason=${reason} strict=1`);
    process.exit(1);
  }
  console.log(`KRSI_RESULT=SKIP reason=${reason}`);
  process.exit(0);
}

function resolveGo() {
  if (process.env.GO_BIN && existsSync(process.env.GO_BIN)) return process.env.GO_BIN;
  const fromPath = spawnSync('go', ['version'], { stdio: 'ignore' });
  if (!fromPath.error && fromPath.status === 0) return 'go';
  const home = os.homedir();
  const candidates = [
    path.join(home, 'sdk', 'go', 'bin', goExe),
    isWin ? 'C:\\Go\\bin\\go.exe' : '/usr/local/go/bin/go',
    isWin ? 'C:\\Program Files\\Go\\bin\\go.exe' : '/usr/lib/go/bin/go',
  ];
  return candidates.find((c) => existsSync(c)) ?? null;
}

const go = resolveGo();
if (!go) unavailable('no-go', '找不到 Go：请把 <GOROOT>/bin 加入 PATH，或设置 GO_BIN=/path/to/go');

// Go 需要一个可写的 build cache。受控环境（CI / Agent 运行时）常常没有
// LOCALAPPDATA 或 HOME，此时 go 会直接拒绝编译，验收链就会红在环境而不是代码上。
// 显式兜底到系统临时目录，让 `npm run test:acceptance` 不依赖宿主环境变量。
const goEnv = {
  ...process.env,
  GOCACHE: process.env.GOCACHE || path.join(os.tmpdir(), 'codelens-go-cache'),
};

const binary = path.join(os.tmpdir(), isWin ? 'krsi.exe' : 'krsi');
const build = spawnSync(go, ['build', '-C', 'krsi', '-o', binary, '.'], {
  cwd: serverRoot,
  stdio: 'inherit',
  env: goEnv,
});
if (build.error) unavailable('go-build-spawn', `编译启动失败：${build.error.message}`);
if (build.status !== 0) {
  console.log('KRSI_RESULT=FAIL reason=go-build');
  process.exit(build.status ?? 1);
}
console.log(`[krsi] 已编译：${binary}`);

const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/krsi-conformance.ts'], {
  cwd: serverRoot,
  stdio: 'inherit',
  env: { ...process.env, KRSI_BIN_PATH: binary },
});
if (run.error) unavailable('krsi-run-spawn', `conformance 启动失败：${run.error.message}`);
const status = run.status ?? 1;
console.log(status === 0 ? 'KRSI_RESULT=PASS' : 'KRSI_RESULT=FAIL reason=conformance');
process.exit(status);
