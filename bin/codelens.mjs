#!/usr/bin/env node
/**
 * CodeLens CLI —— 终端入口（无第三方依赖，Node 22+）。
 *
 *   codelens status | start | stop | restart      服务启停与状态（统一入口 :8789）
 *   codelens open [main|evo|rsi]                  打印对应地址
 *   codelens health [--json]                      健康检查
 *   codelens sessions [list|show|new|rm|use]      会话管理
 *   codelens ask "..."                            在终端里跑一轮 Agent（流式）
 *   codelens config [show|set k=v]
 *
 * 配置：~/.config/codelens/cli.json（600）。API Key 不落盘：用 CODELENS_API_KEY 或 --key。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';

// 管道被提前关闭（如 | head）时不抛 EPIPE
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); });
const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const CONFIG_PATH = process.env.CODELENS_CONFIG || join(homedir(), '.config', 'codelens', 'cli.json');
const TTY = process.stdout.isTTY;
const color = {
  dim: (s) => (TTY ? `\x1b[2m${s}\x1b[0m` : s),
  bold: (s) => (TTY ? `\x1b[1m${s}\x1b[0m` : s),
  red: (s) => (TTY ? `\x1b[31m${s}\x1b[0m` : s),
  green: (s) => (TTY ? `\x1b[32m${s}\x1b[0m` : s),
  yellow: (s) => (TTY ? `\x1b[33m${s}\x1b[0m` : s),
  cyan: (s) => (TTY ? `\x1b[36m${s}\x1b[0m` : s),
};

function loadConfig() {
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return {};
  }
}
function saveConfig(cfg) {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
  try { chmodSync(CONFIG_PATH, 0o600); } catch { /* ignore */ }
}
const cfg = loadConfig();
const baseUrl = (process.env.CODELENS_BASE_URL || cfg.baseUrl || 'http://127.0.0.1:8789').replace(/\/$/, '');

// ── 小工具 ──────────────────────────────────────────────
function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) { flags[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i += 1; }
      else flags[key] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}
async function request(path, { method = 'GET', body, headers = {}, timeoutMs = 15000, raw = false } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (raw) return { res, text };
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || json?.error || text.slice(0, 200) || `HTTP ${res.status}`;
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = res.status;
    err.code = json?.error?.code;
    throw err;
  }
  return json;
}
function deviceHeaders() {
  return cfg.deviceToken ? { 'X-Device-Token': cfg.deviceToken } : {};
}
function fmtTime(ms) {
  if (!ms) return '-';
  const d = new Date(Number(ms));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtUptime(ms) {
  const s = Math.floor(Number(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h${m}m` : `${m}m${s % 60}s`;
}

const HELP = `CodeLens CLI — 终端入口（统一入口 ${baseUrl}）

用法：
  codelens status                         服务与入口状态（/、/evo/、/rsi）
  codelens start | stop | restart         启停主服务 + 推演后端
  codelens open [main|evo|rsi]            打印入口地址
  codelens health [--json]                健康检查（版本 / DB / 沙箱 / MCP / 工具数）
  codelens sessions [list] [--json]       列出会话
  codelens sessions show <id> [--json]    会话详情
  codelens sessions new [--provider p] [--model m] [--title t]
  codelens sessions use <id>              设为当前会话
  codelens sessions rm <id>               删除会话
  codelens ask <文本...>                  在终端里跑一轮 Agent（流式输出）
       --session <id> | --new            指定 / 新建会话（默认沿用当前会话）
       --provider <p> --model <m>        模型（默认取配置 / 服务端首个可用）
       --thinking <0-3>                  思考档位
       --execution plan|goal             执行方式
       --task analyze|explain|debug|optimize|verify  任务模式
       --show-reasoning                  同时显示推理文本
       --key <k>                         本次使用的 API Key（或环境变量 CODELENS_API_KEY）
       --auto-approve                    非交互模式下审批请求自动放行一次（默认自动拒绝）
       --no-approve                      即使终端可交互也不询问，按非交互规则处理（默认拒绝）
  codelens config [show]                  查看配置（${CONFIG_PATH}）
  codelens config set key=value           可设：baseUrl / provider / model / customBaseUrl / sessionId

环境变量：CODELENS_BASE_URL、CODELENS_API_KEY、CODELENS_PROVIDER、CODELENS_MODEL、CODELENS_CONFIG`;

// ── 命令实现 ────────────────────────────────────────────
async function cmdStatus() {
  const probes = [
    ['主工作台', '/'],
    ['推演工作台', '/evo/'],
    ['RSI 看板', '/rsi'],
    ['推演 API', '/evo/api/overview'],
  ];
  console.log(color.bold(`CodeLens · ${baseUrl}`));
  for (const [label, path] of probes) {
    let code = 0;
    try {
      const { res } = await request(path, { raw: true, timeoutMs: 4000 });
      code = res.status;
    } catch { code = 0; }
    const ok = code >= 200 && code < 400;
    console.log(`  ${ok ? color.green('●') : color.red('○')} ${label.padEnd(8, '　')} ${ok ? color.green(String(code)) : color.red(code === 0 ? '不可达' : String(code))}  ${color.dim(path)}`);
  }
  try {
    const h = await request('/api/health', { timeoutMs: 4000 });
    console.log(color.dim(`  pid ${h.pid} · v${h.version} · 运行 ${fmtUptime(h.uptimeMs)} · 工具 ${h.toolCount} · MCP ${h.mcp?.connected ?? 0}/${h.mcp?.configured ?? 0} · DB ${h.db?.ok ? 'ok' : 'FAIL'}`));
  } catch { /* status 已显示不可达 */ }
}

function cmdService(action) {
  const r = spawnSync('sh', [join(REPO, 'run.sh'), action], { stdio: 'inherit' });
  process.exit(r.status ?? 0);
}

function cmdOpen(kind = 'main') {
  const map = { main: '/', evo: '/evo/', rsi: '/rsi' };
  const path = map[kind];
  if (!path) { console.error(`未知入口：${kind}（可选 main / evo / rsi）`); process.exit(2); }
  console.log(`${baseUrl}${path}`);
}

async function cmdHealth(flags) {
  const h = await request('/api/health');
  if (flags.json) { console.log(JSON.stringify(h, null, 2)); return; }
  console.log(`${color.green('●')} ${color.bold(h.status === 'ok' ? '服务正常' : '服务降级')}  v${h.version} (${h.gitCommit})`);
  console.log(`  pid ${h.pid} · 运行 ${fmtUptime(h.uptimeMs)} · 工具 ${h.toolCount} 个`);
  console.log(`  DB ${h.db?.ok ? color.green('ok') : color.red('FAIL')} · ${h.db?.tables ?? '?'} 张表 · 沙箱 ${h.sandbox?.writable ? color.green('可写') : color.red('不可写')}`);
  console.log(`  MCP 已连接 ${h.mcp?.connected ?? 0} / 配置 ${h.mcp?.configured ?? 0} · fatal 计数 ${h.fatals?.total ?? 0}`);
}

async function cmdSessions(positional, flags) {
  const sub = positional[0] || 'list';
  if (sub === 'list') {
    const data = await request('/api/v1/sessions?limit=100', { headers: deviceHeaders() });
    const items = data.items || [];
    if (flags.json) { console.log(JSON.stringify(items, null, 2)); return; }
    if (items.length === 0) { console.log(color.dim('还没有会话。codelens sessions new 或 codelens ask "..." 开始。')); return; }
    for (const s of items) {
      const cur = s.id === cfg.sessionId ? color.cyan('●') : ' ';
      console.log(`${cur} ${color.dim(s.id.slice(0, 8))}  ${String(s.title || '(未命名)').slice(0, 36).padEnd(36, ' ')}  ${color.dim(`${s.model || '-'} · ${s.messageCount ?? 0} 条 · ${fmtTime(s.updatedAt)}`)}`);
    }
    return;
  }
  if (sub === 'show') {
    const id = positional[1] || cfg.sessionId;
    if (!id) { console.error('用法：codelens sessions show <id>'); process.exit(2); }
    const detail = await request(`/api/v1/sessions/${encodeURIComponent(id)}`, { headers: deviceHeaders() });
    if (flags.json) { console.log(JSON.stringify(detail, null, 2)); return; }
    const s = detail.session || detail;
    console.log(color.bold(s.title || '(未命名)') + color.dim(`  ${s.id}`));
    const msgs = detail.messages || s.messages || [];
    for (const m of msgs) {
      const who = m.role === 'user' ? color.cyan('你') : color.yellow('Agent');
      const text = String(m.content || '').replace(/\s+/g, ' ').slice(0, 160);
      console.log(`\n${who}  ${color.dim(fmtTime(m.createdAt ?? m.created_at))}\n  ${text}`);
    }
    return;
  }
  if (sub === 'new') {
    const provider = flags.provider || cfg.provider || 'deepseek';
    const model = flags.model || cfg.model || '';
    if (!model) { console.error('需要 --model <模型名>（或先 codelens config set model=...）'); process.exit(2); }
    const data = await request('/api/v1/sessions', {
      method: 'POST',
      body: { provider, model, ...(flags.title ? { title: String(flags.title) } : {}) },
      headers: deviceHeaders(),
    });
    cfg.deviceToken = data.deviceToken;
    cfg.sessionId = data.session.id;
    saveConfig(cfg);
    console.log(`${color.green('已创建会话')} ${data.session.id}  (${provider} / ${model})`);
    console.log(`恢复码：${color.bold(data.recoveryCode)}  ${color.dim('（只显示一次，请保存）')}`);
    return;
  }
  if (sub === 'use') {
    const id = positional[1];
    if (!id) { console.error('用法：codelens sessions use <id>'); process.exit(2); }
    cfg.sessionId = id; saveConfig(cfg);
    console.log(`当前会话：${id}`);
    return;
  }
  if (sub === 'rm') {
    const id = positional[1];
    if (!id) { console.error('用法：codelens sessions rm <id>'); process.exit(2); }
    await request(`/api/v1/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', headers: deviceHeaders() });
    if (cfg.sessionId === id) { delete cfg.sessionId; saveConfig(cfg); }
    console.log(`已删除会话 ${id}`);
    return;
  }
  console.error(`未知子命令：${sub}\n${HELP}`);
  process.exit(2);
}

async function pickProviderModel(flags) {
  let provider = flags.provider || process.env.CODELENS_PROVIDER || cfg.provider;
  let model = flags.model || process.env.CODELENS_MODEL || cfg.model;
  if (provider && model) return { provider, model };
  try {
    const data = await request('/api/v1/providers');
    const list = data.providers || data.items || [];
    const p = (provider && list.find((x) => x.id === provider)) || list.find((x) => (x.models || []).length > 0);
    if (p) {
      provider = provider || p.id;
      model = model || p.models?.[0]?.id;
    }
  } catch { /* 服务端不可达时走错误提示 */ }
  return { provider, model };
}

async function ensureSession(provider, model, message, flags) {
  if (flags.new || !cfg.sessionId) {
    const data = await request('/api/v1/sessions', {
      method: 'POST',
      body: { provider, model, title: message.slice(0, 40) },
      headers: deviceHeaders(),
    });
    cfg.deviceToken = data.deviceToken;
    cfg.sessionId = data.session.id;
    saveConfig(cfg);
    if (cfg.deviceToken) console.error(color.dim(`[新会话 ${data.session.id.slice(0, 8)} · 恢复码 ${data.recoveryCode}]`));
    return data.session.id;
  }
  return flags.session || cfg.sessionId;
}

function parseSSE(buffer, onEvent) {
  let rest = buffer;
  let idx;
  while ((idx = rest.indexOf('\n\n')) !== -1) {
    const frame = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    let event = 'message';
    const dataLines = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) continue;
    let data;
    try { data = JSON.parse(dataLines.join('\n')); } catch { continue; }
    onEvent(event, data);
  }
  return rest;
}

async function cmdAsk(positional, flags) {
  const message = positional.join(' ').trim();
  if (!message) { console.error('用法：codelens ask "任务描述"'); process.exit(2); }
  const apiKey = String(flags.key || process.env.CODELENS_API_KEY || '').trim();
  if (!apiKey) {
    console.error(color.red('缺少 API Key。') + '用环境变量 CODELENS_API_KEY 或 --key <key> 提供（密钥只在本次请求里透传，不落盘）。');
    process.exit(2);
  }
  const { provider, model } = await pickProviderModel(flags);
  if (!provider || !model) {
    console.error('无法确定 provider/model：用 --provider / --model 指定，或 codelens config set provider=... model=...');
    process.exit(2);
  }
  const sessionId = await ensureSession(provider, model, message, flags);

  const body = {
    sessionId, provider, model, apiKey, message,
    channelMode: 'auto', temperature: 0.3, maxTokens: 16384,
  };
  if (flags.thinking !== undefined) body.thinkingLevel = Number(flags.thinking);
  if (flags.execution) body.executionMode = String(flags.execution);
  if (flags.task) body.taskKind = String(flags.task);
  if (cfg.customBaseUrl && provider === 'custom') body.customBaseUrl = cfg.customBaseUrl;

  const res = await fetch(`${baseUrl}/api/v1/agent/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...deviceHeaders() },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const text = await res.text();
    let msg = text.slice(0, 300);
    try { msg = JSON.parse(text)?.error?.message || msg; } catch { /* ignore */ }
    console.error(color.red(`请求失败（HTTP ${res.status}）：${msg}`));
    process.exit(1);
  }

  console.log(color.dim(`${provider} / ${model} · 会话 ${sessionId.slice(0, 8)} · 输入 /exit 可中断`));
  const rl = TTY && !flags['no-approve'] ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
  let printedNewline = false;
  let summary = null;
  let failed = null;

  const handle = async (event, data) => {
    switch (event) {
      case 'delta':
        if (data.text) { process.stdout.write(data.text); printedNewline = false; }
        break;
      case 'reasoning':
        if (flags['show-reasoning'] && data.text) process.stderr.write(color.dim(data.text));
        break;
      case 'tool_call':
        if (!printedNewline) { process.stdout.write('\n'); printedNewline = true; }
        console.log(color.cyan(`  ⚙ ${data.displayName || data.name}(${JSON.stringify(data.arguments ?? {}).slice(0, 90)})`));
        break;
      case 'tool_result':
        console.log(`    ${data.status === 'success' ? color.green('✓') : color.red('✗')} ${data.name}: ${String(data.summary || '').slice(0, 120)}`);
        break;
      case 'tool_approval_required': {
        if (!printedNewline) { process.stdout.write('\n'); printedNewline = true; }
        console.log(color.yellow(`  ⚠ 需要审批：${data.displayName || data.name} · 风险 ${data.risk} · ${data.reason || ''}`));
        console.log(color.dim(`    参数：${JSON.stringify(data.arguments ?? {}).slice(0, 160)}`));
        let decision;
        if (rl) {
          const ans = (await rl.question(`  允许？[${color.green('y')}]本次 / [${color.cyan('s')}]本会话 / [${color.red('n')}]拒绝：`)).trim().toLowerCase();
          decision = ans === 's' ? 'allow_session' : ans === 'y' || ans === '' ? 'allow_once' : 'reject';
          console.log(color.dim(`  已提交：${decision}`));
        } else {
          // 非交互（管道 / --no-approve）：不挂起，默认拒绝；--auto-approve 可自动放行一次
          decision = flags['auto-approve'] ? 'allow_once' : 'reject';
          console.log(color.dim(`  非交互模式 → 自动 ${decision}（需要自动放行请加 --auto-approve）`));
        }
        await request(`/api/v1/approvals/${encodeURIComponent(data.approvalId)}`, { method: 'POST', body: { token: data.approvalToken, decision } });
        break;
      }
      case 'sandbox_grant_required':
        console.log(color.yellow(`  ⚠ 需要沙箱授权：${data.dir || data.path || JSON.stringify(data).slice(0, 120)}（请在网页端授权）`));
        break;
      case 'error':
        failed = `${data.code || 'ERROR'}: ${data.message || ''}`;
        console.error(`\n${color.red('✗ ' + failed)}`);
        break;
      case 'done':
        summary = data;
        break;
      default:
        break;
    }
  };

  const decoder = new TextDecoder();
  let buffer = '';
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // 逐帧解析；异步 handler 顺序 await
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const events = [];
        parseSSE(frame + '\n\n', (e, d) => events.push([e, d]));
        for (const [e, d] of events) await handle(e, d);
      }
    }
  } finally {
    rl?.close();
  }
  if (!printedNewline) process.stdout.write('\n');
  if (summary) {
    console.log(color.dim(`— 完成 · ${summary.finishReason} · 工具 ${summary.toolCallCount} 次 · tokens ${summary.usage?.promptTokens ?? 0}/${summary.usage?.completionTokens ?? 0}`));
  }
  if (failed) process.exit(1);
}

function cmdConfig(positional) {
  const sub = positional[0] || 'show';
  if (sub === 'set') {
    for (const pair of positional.slice(1)) {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const k = pair.slice(0, eq);
      const v = pair.slice(eq + 1);
      if (!['baseUrl', 'provider', 'model', 'customBaseUrl', 'sessionId', 'deviceToken'].includes(k)) {
        console.error(`不支持的配置项：${k}`);
        continue;
      }
      cfg[k] = v;
    }
    saveConfig(cfg);
    console.log(`已写入 ${CONFIG_PATH}`);
    return;
  }
  const shown = { ...cfg };
  if (shown.deviceToken) shown.deviceToken = `${String(shown.deviceToken).slice(0, 6)}…（已保存）`;
  console.log(JSON.stringify({ configPath: CONFIG_PATH, baseUrl, ...shown }, null, 2));
}

// ── 入口 ────────────────────────────────────────────────
const argv = process.argv.slice(2);
const cmd = argv[0];
const { positional, flags } = parseArgs(argv.slice(1));

try {
  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      if (cmd === undefined) await cmdStatus();
      break;
    case 'status': await cmdStatus(); break;
    case 'start':
    case 'stop':
    case 'restart': cmdService(cmd); break;
    case 'open': cmdOpen(positional[0]); break;
    case 'health': await cmdHealth(flags); break;
    case 'sessions': await cmdSessions(positional, flags); break;
    case 'ask': await cmdAsk(positional, flags); break;
    case 'config': cmdConfig(positional); break;
    case 'version':
    case '--version': console.log('codelens-cli 1.0.0'); break;
    default:
      console.error(`未知命令：${cmd}\n`);
      console.log(HELP);
      process.exit(2);
  }
} catch (err) {
  console.error(color.red(`错误：${err?.message || err}`));
  if (err?.status === 0 || err?.cause?.code === 'ECONNREFUSED' || /fetch failed/i.test(String(err?.message))) {
    console.error(color.dim('提示：服务可能未启动，先执行 codelens start'));
  }
  process.exit(1);
}
