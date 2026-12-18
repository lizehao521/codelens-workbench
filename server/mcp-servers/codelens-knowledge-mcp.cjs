#!/usr/bin/env node
/**
 * codelens-knowledge-mcp —— 真实 stdio MCP server（片5 实战接线）。
 * 协议：MCP over stdio（JSON-RPC 2.0 行分隔）。零依赖，纯 Node。
 * 工具：
 *   - kb_search(query, topK?)  在知识库 JSON（data/knowledge-base.json）里做词频检索
 *   - kb_list()               列出知识库条目
 * 知识库由 workbench 数据侧维护；检索结果作为工具结果回灌 Agent 上下文（走审批）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const KB_FILE = process.env.KB_FILE
  ? path.resolve(process.env.KB_FILE)
  : path.join(__dirname, '..', 'data', 'knowledge-base.json');

/**
 * 三态读取（P0-3）：文件缺失/不可读、JSON 损坏、结构非法 → isError:true
 * （回包带错误信息 + console.error 留痕，可与「合法空库」区分）；
 * 合法文件且 items 数组为空 → 合法空库（由调用方补「知识库为空」提示）。
 */
function readKb() {
  let raw;
  try {
    raw = fs.readFileSync(KB_FILE, 'utf8');
  } catch (err) {
    const message = `知识库文件缺失或不可读：${err instanceof Error ? err.message : String(err)}`;
    console.error('[kb]', message);
    return { isError: true, message };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) {
      const message = '知识库结构非法：缺少 items 数组';
      console.error('[kb]', message);
      return { isError: true, message };
    }
    return { isError: false, items: parsed.items };
  } catch (err) {
    const message = `知识库 JSON 损坏：${err instanceof Error ? err.message : String(err)}`;
    console.error('[kb]', message);
    return { isError: true, message };
  }
}

const tools = [
  {
    name: 'kb_search',
    description: '在 CodeLens 知识库中检索条目（标题+正文词频匹配），返回 topK 条摘要。适合跨会话结论召回。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索词（中文/英文均可）' },
        topK: { type: 'integer', description: '返回条数，默认 5，上限 20', minimum: 1, maximum: 20 },
      },
      required: ['query'],
    },
  },
  {
    name: 'kb_list',
    description: '列出知识库全部条目的标题与标签。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function score(item, query) {
  const q = query.toLowerCase();
  // 蓝方审查 FIX：畸形条目（缺 tags/title/body）不得崩溃进程——字段兜底为空串。
  const tags = Array.isArray(item.tags) ? item.tags.join(' ') : '';
  const hay = `${item.title ?? ''} ${tags} ${item.body ?? ''}`.toLowerCase();
  let s = 0;
  for (const word of q.split(/\s+/).filter(Boolean)) {
    const hits = hay.split(word).length - 1;
    s += hits * ((item.title ?? '').toLowerCase().includes(word) ? 3 : 1);
  }
  return s;
}

function callTool(name, args) {
  try {
    if (name === 'kb_list') {
      const kb = readKb();
      if (kb.isError) return { content: [{ type: 'text', text: kb.message }], isError: true };
      if (kb.items.length === 0) {
        return { content: [{ type: 'text', text: '知识库为空（尚无任何可召回条目）' }] };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(kb.items.map((i) => ({ id: i.id ?? '', title: i.title ?? '', tags: Array.isArray(i.tags) ? i.tags : [] })), null, 2) }],
      };
    }
    if (name === 'kb_search') {
      const query = String(args.query ?? '');
      const topK = Math.min(20, Math.max(1, Number(args.topK ?? 5)));
      // 红蓝对抗 FIX：空查询是错误条件，必须 isError:true（MCP 协议约定）。
      if (!query.trim()) return { content: [{ type: 'text', text: 'query 为空' }], isError: true };
      const kb = readKb();
      if (kb.isError) return { content: [{ type: 'text', text: kb.message }], isError: true };
      if (kb.items.length === 0) {
        return { content: [{ type: 'text', text: `知识库为空，无「${query}」相关条目` }] };
      }
      const items = kb.items
        .map((i) => ({ i, s: score(i, query) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, topK);
      if (items.length === 0) return { content: [{ type: 'text', text: `知识库无「${query}」相关条目` }] };
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(items.map((x) => ({ id: x.i.id ?? '', title: x.i.title ?? '', tags: Array.isArray(x.i.tags) ? x.i.tags : [], snippet: String(x.i.body ?? '').slice(0, 160), score: x.s })), null, 2),
        }],
      };
    }
    return { content: [{ type: 'text', text: `未知工具：${name}` }], isError: true };
  } catch (err) {
    // 蓝方审查 FIX：任何异常都走 isError，不让进程崩溃（不阻断主链路）。
    return { content: [{ type: 'text', text: `工具执行失败：${err.message}` }], isError: true };
  }
}

function send(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

let buffer = '';
process.stdin.on('data', (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    const id = msg.id;
    const method = msg.method;

    if (method === 'initialize') {
      send(id, {
        protocolVersion: msg.params?.protocolVersion ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'codelens-knowledge', version: '1.0.0' },
      });
    } else if (method === 'notifications/initialized') {
      // notification：无 id，不回包。
    } else if (method === 'tools/list') {
      send(id, { tools });
    } else if (method === 'tools/call') {
      const result = callTool(msg.params?.name ?? '', msg.params?.arguments ?? {});
      send(id, { content: result.content, ...(result.isError ? { isError: true } : {}) });
    } else if (id !== undefined) {
      send(id, { error: { code: -32601, message: `方法不存在：${method}` } });
    }
  }
});

process.stdin.on('end', () => process.exit(0));
