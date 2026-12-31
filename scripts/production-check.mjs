#!/usr/bin/env node
/** T-10 生产落地检查单自动化：build / server / http / browser_console / version_ssot。
 * 用法：node scripts/production-check.mjs [--port <n>] [--skip-build] [--out <json>]
 * 退出码：0=全 PASS，2=DEGRADED（含 UNEXEC），1=任一 FAIL。纯函数可被外部 import 而不触发 CLI。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ── 共享契约判据（纯函数，逐字导出） ──────────────────────────────────────────
export function classifyHealth(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 'FAIL', detail: 'health body is not an object' };
  const tables = body.tables;
  if (body.db?.ok === true && Number.isInteger(tables) && tables > 0) {
    return { status: 'PASS', detail: `db.ok=true, tables=${tables}` };
  }
  return { status: 'FAIL', detail: `db.ok=${String(body.db?.ok)}, tables=${String(tables)}` };
}
export function classifyHtml(html) {
  if (typeof html === 'string' && html.length > 0 && html.includes('id="root"')) {
    return { status: 'PASS', detail: 'index.html contains id="root"' };
  }
  return { status: 'FAIL', detail: 'index.html missing or lacks id="root"' };
}
export function classifyConsoleErrors(events) {
  if (!Array.isArray(events)) return { status: 'FAIL', detail: 'events is not an array' };
  const errors = events.filter((e) => e && (e.type === 'pageerror' || (e.type === 'console' && e.level === 'error')));
  if (errors.length === 0) return { status: 'PASS', detail: `0 console errors (${events.length} events)` };
  return { status: 'FAIL', detail: `${errors.length} console errors: ${errors.map((e) => String(e.text ?? '')).join(' | ')}` };
}
export function summarizeReadings(readings) {
  if (!Array.isArray(readings) || readings.length === 0) return 'FAIL';
  const allowed = new Set(['PASS', 'FAIL', 'UNEXEC']);
  if (readings.some((r) => !r || typeof r !== 'object' || !allowed.has(r.status))) return 'FAIL';
  if (readings.some((r) => r.status === 'FAIL')) return 'FAIL';
  if (readings.some((r) => r.status === 'UNEXEC')) return 'DEGRADED';
  return 'PASS';
}

const WIN_STD_BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];
function browserCandidates(platform, env) {
  const home = env.HOME || env.USERPROFILE || '', local = env.LOCALAPPDATA || '';
  if (platform === 'win32') return [...WIN_STD_BROWSERS, ...(local ? [
      `${local}/ms-playwright/chromium-*/chrome-win/chrome.exe`, `${local}/ms-playwright/chromium_headless_shell-*/chrome-win/headless_shell.exe`,
    ] : []),
  ];
  if (platform === 'linux') return [
    ...(home ? [`${home}/.cache/ms-playwright/chromium_headless_shell-*/chrome-linux/headless_shell`,
      `${home}/.cache/ms-playwright/chromium-*/chrome-linux/chrome`,
      `${home}/.cache/ms-playwright/chromium-*/chrome-linux/headless_shell`] : []),
    '~/.cache/ms-playwright/chromium_headless_shell-*/chrome-linux/headless_shell',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  ];
  if (platform === 'darwin') return [
    ...(home ? [`${home}/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-mac/Chromium.app/Contents/MacOS/Chromium`,
      `${home}/Library/Caches/ms-playwright/chromium-*/chrome-mac/Chromium.app/Contents/MacOS/Chromium`] : []),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  return [];
}
export function parseBrowserPath(env, platform, existsFn) {
  const e = env || {};
  const check = typeof existsFn === 'function' ? existsFn : (p) => existsSync(p);
  const candidates = [
    ...(e.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? [e.PLAYWRIGHT_CHROMIUM_EXECUTABLE] : []),
    ...browserCandidates(platform, e),
  ];
  for (const p of candidates) if (check(p) === true) return p;
  return null;
}

const children = new Set();
const tempFiles = [];
let orphanBuildPid = null;
function tail(text, max = 600) {
  const s = String(text || '').trim();
  return s.length > max ? `…${s.slice(-max)}` : s;
}
function reading(name, status, detail) { return { name, status, detail }; }
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}
function killPidTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  } else {
    try { process.kill(pid, 'SIGTERM'); } catch { /* 已退出 */ }
  }
}
async function cleanup() {
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      killPidTree(child.pid);
      try { child.kill(); } catch { /* 已退出 */ }
    }
  }
  children.clear();
  killPidTree(orphanBuildPid);
  orphanBuildPid = null;
  for (const f of tempFiles) { try { rmSync(f, { force: true }); } catch { /* 尽力而为 */ } }
}
/** 解析 ms-playwright 缓存路径中的版本号通配符，返回真实存在的文件路径。 */
function resolveGlob(p) {
  if (!p.includes('*')) return existsSync(p) ? p : null;
  const parts = p.replace(/\\/g, '/').split('/');
  let dirs = [/^[A-Za-z]:$/.test(parts[0]) ? `${parts[0]}/` : (parts[0] || '/')];
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const next = [];
    for (const d of dirs) {
      const base = path.join(d, seg);
      if (!seg.includes('*')) { next.push(base); continue; }
      const parent = path.dirname(base);
      if (!existsSync(parent)) continue;
      const rx = new RegExp('^' + seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '[^/\\\\]*') + '$');
      for (const ent of readdirSync(parent, { withFileTypes: true })) {
        if (rx.test(ent.name)) next.push(path.join(parent, ent.name));
      }
    }
    dirs = next;
    if (!dirs.length) return null;
  }
  for (const d of dirs) if (existsSync(d)) return d.replace(/\\/g, '/');
  return null;
}
function parseArgs(argv) {
  const opts = { port: null, skipBuild: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--skip-build') opts.skipBuild = true;
    else if (a === '--port' || a.startsWith('--port=')) {
      const v = a === '--port' ? argv[++i] : a.slice('--port='.length);
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`invalid --port: ${v}`);
      opts.port = n;
    } else if (a === '--out' || a.startsWith('--out=')) {
      const v = a === '--out' ? argv[++i] : a.slice('--out='.length);
      if (!v) throw new Error('--out requires a path');
      opts.out = v;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function runBuild(skip) {
  if (skip) return reading('build', 'UNEXEC', 'skipped by --skip-build');
  const r = spawnSync('npm', ['run', 'build'], {
    cwd: ROOT, encoding: 'utf8', timeout: 300_000, windowsHide: true,
    shell: process.platform === 'win32', maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error?.code === 'ETIMEDOUT' && r.pid) orphanBuildPid = r.pid;
  if (r.error) return reading('build', 'FAIL', `npm run build error: ${r.error.message}`);
  if (r.status !== 0) return reading('build', 'FAIL', `npm run build exit ${r.status}: ${tail(r.stderr || r.stdout)}`);
  return reading('build', 'PASS', 'npm run build exit 0');
}
async function runServer(port) {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', LLM_SERVER_API_KEY: '' };
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'dist', 'app.js')], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  children.add(child);
  child.stdout.on('data', () => {});
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const deadline = Date.now() + 30_000;
  let lastErr = '';
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      return reading('server', 'FAIL', `server exited (${child.exitCode ?? child.signalCode}): ${tail(stderr)}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
      const raw = await res.json();
      // 真实 /api/health 把表数放在 db.tables；归一化后再判定，另加进程身份与降级态防线。
      const body = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...raw, tables: raw.db?.tables } : raw;
      const v = classifyHealth(body);
      const extra = [];
      if (raw?.pid !== child.pid) extra.push(`pid mismatch (${String(raw?.pid)} != ${child.pid})`);
      if (raw?.status !== 'ok') extra.push(`status=${String(raw?.status)}`);
      if (raw?.fatals?.total !== 0) extra.push(`fatals=${String(raw?.fatals?.total)}`);
      if (Array.isArray(raw?.db?.missingTables) && raw.db.missingTables.length > 0) {
        extra.push(`missingTables=${raw.db.missingTables.join(',')}`);
      }
      const status = res.ok && v.status === 'PASS' && extra.length === 0 ? 'PASS' : 'FAIL';
      return reading('server', status, `HTTP ${res.status}; ${v.detail}${extra.length ? '; ' + extra.join('; ') : ''}`);
    } catch (e) { lastErr = e.message; }
    await new Promise((r) => setTimeout(r, 250));
  }
  return reading('server', 'FAIL', `health poll timeout 30s (${lastErr}); ${tail(stderr)}`);
}
async function runHttp(port) {
  const base = `http://127.0.0.1:${port}`;
  try {
    const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return reading('http', 'FAIL', `GET / → HTTP ${res.status}`);
    const html = await res.text();
    const v = classifyHtml(html);
    if (v.status !== 'PASS') return reading('http', v.status, v.detail);
    const assets = [...new Set([...html.matchAll(/["'](\/assets\/[^"'\s?#]+)["']/g)].map((m) => m[1]))];
    const failures = [];
    for (const a of assets) {
      try {
        const ar = await fetch(base + a, { signal: AbortSignal.timeout(8000) });
        if (ar.status !== 200) failures.push(`${a} → ${ar.status}`);
        else await ar.arrayBuffer();
      } catch (e) { failures.push(`${a} → ${e.message}`); }
    }
    const jsAssets = assets.filter((a) => a.endsWith('.js'));
    if (jsAssets.length === 0) return reading('http', 'FAIL', `GET / PASS but no /assets/*.js found (empty SPA shell)`);
    if (failures.length) {
      return reading('http', 'FAIL', `assets ${assets.length - failures.length}/${assets.length} 200; ${failures.join(', ')}`);
    }
    return reading('http', 'PASS', `GET / PASS; assets ${assets.length}/${assets.length} 200 (js=${jsAssets.length})`);
  } catch (e) { return reading('http', 'FAIL', `GET / error: ${e.message}`); }
}
async function runBrowser(port) {
  const tmpl = parseBrowserPath(process.env, process.platform, (p) => resolveGlob(p) !== null);
  const exe = tmpl ? resolveGlob(tmpl) : null;
  if (!exe) return reading('browser_console', 'UNEXEC', 'no supported browser executable found');
  let pw;
  try {
    pw = await import(pathToFileURL(path.join(ROOT, 'client', 'node_modules', 'playwright', 'index.mjs')).href);
  } catch (e) { return reading('browser_console', 'UNEXEC', `playwright unavailable: ${e.message}`); }
  let browser;
  try {
    browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'], timeout: 30_000 });
    const page = await browser.newPage();
    const events = [];
    page.on('console', (m) => events.push({ type: 'console', level: m.type(), text: m.text() }));
    page.on('pageerror', (e) => events.push({ type: 'pageerror', text: e instanceof Error ? e.message : String(e) }));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load', timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 800));
    const rendered = await page.locator('#root > *').count();
    const v = classifyConsoleErrors(events);
    if (rendered === 0) return reading('browser_console', 'FAIL', 'empty #root (blank page)');
    return reading('browser_console', v.status, `${v.detail}; #root children=${rendered}`);
  } catch (e) {
    return reading('browser_console', 'FAIL', `browser check error: ${e.message}`);
  } finally { if (browser) { try { await browser.close(); } catch { /* 尽力而为 */ } } }
}
function runVersionSsot() {
  const r = spawnSync(process.execPath, ['scripts/check-version-ssot.mjs'], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  if (r.error) return reading('version_ssot', 'FAIL', `check-version-ssot error: ${r.error.message}`);
  if (r.status !== 0) return reading('version_ssot', 'FAIL', `exit ${r.status}: ${tail(r.stderr || r.stdout)}`);
  return reading('version_ssot', 'PASS', 'check-version-ssot exit 0');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const port = opts.port ?? await freePort();
  const readings = [];
  try {
    readings.push(runBuild(opts.skipBuild));
    readings.push(await runServer(port));
    readings.push(await runHttp(port));
    readings.push(await runBrowser(port));
    readings.push(runVersionSsot());
    const output = { status: summarizeReadings(readings), readings, at: new Date().toISOString(), port };
    const json = JSON.stringify(output, null, 2) + '\n';
    if (opts.out) {
      mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      writeFileSync(opts.out, json, 'utf8');
    }
    process.stdout.write(json);
    process.exitCode = output.status === 'PASS' ? 0 : output.status === 'DEGRADED' ? 2 : 1;
  } finally { await cleanup(); }
}
function isMainModule() {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
if (isMainModule()) {
  try { await main(); } catch (e) {
    process.stdout.write(JSON.stringify({ status: 'FAIL', readings: [], at: new Date().toISOString(), error: e.message }, null, 2) + '\n');
    process.stderr.write(`production-check error: ${e.message}\n`);
    process.exitCode = 1;
  } finally { await cleanup(); }
}
