/**
 * production-check.test.mjs — T-10 共享契约对抗验收（Review-B / M2 批次4）
 * 仅依赖 ./production-check.mjs 的公开纯函数导出；使用内存真实 fixtures，不启动服务。
 *   node --test scripts/production-check.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyHealth, classifyHtml, classifyConsoleErrors, summarizeReadings, parseBrowserPath,
} from './production-check.mjs';

/** 兼容 {status, detail} 与裸 'PASS'/'FAIL' 两种契约返回形态，不绑死实现细节。 */
const statusOf = r => (typeof r === 'string' ? r : r?.status);
const assertStatus = (r, expected, msg) => assert.equal(statusOf(r), expected, msg);
const detailText = r => JSON.stringify(r?.detail ?? r ?? '');

const HEALTH_OK = { db: { ok: true }, tables: 23 };
const HTML_OK = '<!doctype html><html><head><title>CodeLens</title></head>'
  + '<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>';
const EV = (type, text, level) => (level === undefined ? { type, text } : { type, text, level });
const READING = (name, status) => ({ name, status });
const ENV_CHROME = 'D:\\tools\\chromium\\chrome.exe';

// ── 1. classifyHealth ────────────────────────────────────────────────────────
test('classifyHealth: 正常健康体 {db:{ok:true}, tables:23} → PASS', () => {
  const r = classifyHealth(HEALTH_OK);
  assertStatus(r, 'PASS');
  assert.ok(typeof r === 'object' && r !== null && 'detail' in r, 'PASS 应带 detail 字段');
});

test('classifyHealth: db.ok=false → FAIL', () => {
  assertStatus(classifyHealth({ db: { ok: false }, tables: 23 }), 'FAIL');
  assertStatus(classifyHealth({ db: { ok: false, error: 'ECONNREFUSED' }, tables: 23 }), 'FAIL');
  assertStatus(classifyHealth({ db: { ok: 'true' }, tables: 23 }), 'FAIL', 'ok 必须严格为 true');
  assertStatus(classifyHealth({ tables: 23 }), 'FAIL', '缺少 db 不得放行');
});

test('classifyHealth: tables=0 或负数 / 缺省 → FAIL', () => {
  for (const body of [
    { db: { ok: true }, tables: 0 },
    { db: { ok: true }, tables: -1 },
    { db: { ok: true } },
  ]) assertStatus(classifyHealth(body), 'FAIL', JSON.stringify(body));
});

test('classifyHealth: tables 为字符串或非整数 → FAIL（禁止弱类型假绿）', () => {
  for (const tables of ['23', 23.5, NaN, Infinity, true, null, [23]]) {
    assertStatus(classifyHealth({ db: { ok: true }, tables }), 'FAIL', `tables=${String(tables)}`);
  }
});

test('classifyHealth: null / undefined / 数字 / 数组 → FAIL', () => {
  for (const body of [null, undefined, 23, [], true]) {
    assertStatus(classifyHealth(body), 'FAIL', `body=${String(body)}`);
  }
});

test('classifyHealth: 非法 JSON 字符串与 HTTP 200 假绿页面 → FAIL', () => {
  for (const body of ['{"db":{"ok":true},', '{bad json', '', '200 OK', HTML_OK]) {
    assertStatus(classifyHealth(body), 'FAIL', `防 HTTP 200 假绿: ${body.slice(0, 40)}`);
  }
});

test('classifyHealth: db 非对象 → FAIL', () => {
  for (const db of [null, 'ok', 1, []]) {
    assertStatus(classifyHealth({ db, tables: 23 }), 'FAIL', `db=${String(db)}`);
  }
});

// ── 2. classifyHtml ──────────────────────────────────────────────────────────
test('classifyHtml: 含 id="root" 的真实 SPA 首页 → PASS', () => {
  assertStatus(classifyHtml(HTML_OK), 'PASS');
});

test('classifyHtml: 空串 / 空白 / null / undefined / 非字符串 → FAIL', () => {
  for (const html of ['', '   \n\t', null, undefined, 200, {}, ['id="root"']]) {
    assertStatus(classifyHtml(html), 'FAIL', `html=${String(html)}`);
  }
});

test('classifyHtml: 挂载点为 id="other" → FAIL', () => {
  assertStatus(classifyHtml('<html><body><div id="other"></div></body></html>'), 'FAIL');
});

test('classifyHtml: 错误页与残缺 root 标记 → FAIL', () => {
  for (const html of ['<html><body>502 Bad Gateway</body></html>', '<div id="roo">', '<div>root</div>']) {
    assertStatus(classifyHtml(html), 'FAIL', html);
  }
});

// ── 3. classifyConsoleErrors ─────────────────────────────────────────────────
test('classifyConsoleErrors: 空数组 → PASS', () => {
  assertStatus(classifyConsoleErrors([]), 'PASS');
});

test('classifyConsoleErrors: 仅 warn / info / log / 无 level → PASS', () => {
  const events = [
    EV('console', 'React DevTools warn', 'warn'),
    EV('console', '[vite] connected', 'info'),
    EV('console', 'debug trace', 'log'),
    EV('console', 'no-level message'),
  ];
  assertStatus(classifyConsoleErrors(events), 'PASS');
});

test('classifyConsoleErrors: console + level:"error" → FAIL', () => {
  assertStatus(classifyConsoleErrors([EV('console', 'Failed to load resource: 500', 'error')]), 'FAIL');
});

test('classifyConsoleErrors: pageerror → FAIL', () => {
  assertStatus(classifyConsoleErrors([EV('pageerror', 'Uncaught TypeError: x is undefined')]), 'FAIL');
});

test('classifyConsoleErrors: 混合事件仅报真实错误条目（不含 warn/info）', () => {
  const events = [
    EV('console', 'WARN_NOISE', 'warn'),
    EV('console', 'CONSOLE_EXPLODE', 'error'),
    EV('console', 'INFO_NOISE', 'info'),
    EV('pageerror', 'PAGE_BOOM'),
    EV('console', 'LOG_NOISE', 'log'),
  ];
  const r = classifyConsoleErrors(events);
  assertStatus(r, 'FAIL');
  const detail = detailText(r);
  assert.match(detail, /CONSOLE_EXPLODE/, '应报告 console.error');
  assert.match(detail, /PAGE_BOOM/, '应报告 pageerror');
  assert.doesNotMatch(detail, /WARN_NOISE|INFO_NOISE|LOG_NOISE/, '不得把非错误事件当作错误上报');
});

test('classifyConsoleErrors: 非数组输入 fail-closed → FAIL', () => {
  for (const events of [null, undefined, 'boom', {}]) {
    assertStatus(classifyConsoleErrors(events), 'FAIL', `events=${String(events)}`);
  }
});

// ── 4. summarizeReadings ─────────────────────────────────────────────────────
test('summarizeReadings: 全 PASS → PASS', () => {
  assertStatus(summarizeReadings([
    READING('api-health', 'PASS'), READING('ui-root', 'PASS'), READING('console-errors', 'PASS'),
  ]), 'PASS');
});

test('summarizeReadings: 全 UNEXEC → DEGRADED', () => {
  assertStatus(summarizeReadings([
    READING('api-health', 'UNEXEC'), READING('ui-root', 'UNEXEC'),
  ]), 'DEGRADED');
});

test('summarizeReadings: PASS + UNEXEC → DEGRADED', () => {
  assertStatus(summarizeReadings([
    READING('api-health', 'PASS'), READING('browser-path', 'UNEXEC'),
  ]), 'DEGRADED');
});

test('summarizeReadings: 任一 FAIL（即使伴随 UNEXEC）→ FAIL', () => {
  assertStatus(summarizeReadings([
    READING('api-health', 'PASS'), READING('console-errors', 'FAIL'), READING('ui-root', 'UNEXEC'),
  ]), 'FAIL');
});

test('summarizeReadings: 空数组 → FAIL（fail-closed，拒绝零执行假绿）', () => {
  // 契约字面逻辑无 FAIL/UNEXEC 会得 PASS，但零读数等于未做任何验收，
  // 绝不能给出可通过的绿灯；也不同于“部分未执行”的 DEGRADED，故判 FAIL。
  assertStatus(summarizeReadings([]), 'FAIL');
});

// ── 5. parseBrowserPath ──────────────────────────────────────────────────────
test('parseBrowserPath: env 优先且命中即短停（调用计数=1）', () => {
  const calls = [];
  const got = parseBrowserPath({ PLAYWRIGHT_CHROMIUM_EXECUTABLE: ENV_CHROME }, 'win32',
    p => { calls.push(p); return true; });
  assert.equal(got, ENV_CHROME);
  assert.equal(calls.length, 1, '首个命中后不得继续探测其他候选');
});

test('parseBrowserPath: env 不存在时继续回退到 Windows Edge', () => {
  const calls = [];
  const got = parseBrowserPath({ PLAYWRIGHT_CHROMIUM_EXECUTABLE: 'D:\\missing\\chrome.exe' }, 'win32',
    p => { calls.push(p); return /msedge\.exe$/i.test(String(p)); });
  assert.match(String(got), /msedge\.exe$/i);
  assert.notEqual(got, 'D:\\missing\\chrome.exe');
  assert.ok(calls.includes('D:\\missing\\chrome.exe'), '应先探测 env 路径');
  assert.ok(calls.length > 1, 'env 落空后应继续回退');
});

test('parseBrowserPath: Windows 平台无 env 命中 Edge 标准路径', () => {
  const got = parseBrowserPath({}, 'win32', p => /msedge\.exe$/i.test(String(p)));
  assert.equal(typeof got, 'string');
  assert.match(got, /msedge\.exe$/i);
});

test('parseBrowserPath: Linux 平台命中 ms-playwright 缓存', () => {
  const got = parseBrowserPath({}, 'linux', p => String(p).includes('ms-playwright'));
  assert.equal(typeof got, 'string');
  assert.match(got, /ms-playwright/);
});

test('parseBrowserPath: 全部不存在 → null（Win/Linux 双平台）', () => {
  const env = { PLAYWRIGHT_CHROMIUM_EXECUTABLE: 'D:\\missing\\chrome.exe' };
  for (const platform of ['win32', 'linux']) {
    assert.equal(parseBrowserPath(env, platform, () => false), null, platform);
  }
});

test('parseBrowserPath: existsFn 在首个回退命中即停止（调用计数验证）', () => {
  for (const [platform, isHit] of [
    ['win32', p => /msedge\.exe$/i.test(String(p))],
    ['linux', p => String(p).includes('ms-playwright')],
  ]) {
    const calls = [];
    const got = parseBrowserPath({}, platform, p => { calls.push(p); return isHit(p); });
    const firstHit = calls.findIndex(isHit);
    assert.ok(firstHit >= 0, `${platform}: 应命中标准候选`);
    assert.equal(got, calls[firstHit], `${platform}: 应返回首个命中路径`);
    assert.equal(calls.length, firstHit + 1, `${platform}: 首个命中后不得再调用 existsFn`);
  }
});
