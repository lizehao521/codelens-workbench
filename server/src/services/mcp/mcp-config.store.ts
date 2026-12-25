/**
 * MCP server config store: JSON file at <server root>/config/mcp-servers.json.
 * No table in the DB (spec 6: config is operational, not audit data). Env values
 * are persisted but NEVER returned by the API (secret hygiene, spec 7.6.4).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendServiceAudit } from '../rsi/service-audit-log.js';

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  enabled: boolean;
}

interface ConfigFile {
  servers: McpServerConfig[];
}

/**
 * 当前模块所在目录。打包态（esbuild cjs bundle）import.meta.url 为空会抛错，
 * 返回 cwd 兜底；桌面态由 MCP_CONFIG_PATH env 指定可写位置，不会走到这里。
 */
function moduleDir(): string {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

function configPath(): string {
  let dir = moduleDir();
  for (;;) {
    if (existsSync(path.join(dir, 'package.json'))) return path.join(dir, 'config', 'mcp-servers.json');
    const parent = path.dirname(dir);
    if (parent === dir) return path.join(dir, 'config', 'mcp-servers.json');
    dir = parent;
  }
}

/** 逐元素校验：只判 Array.isArray 会把 [null] / {A:1} 带进 spawn，运行时才炸。 */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every((item) => typeof item === 'string');
}

function hasIdentity(s: Partial<McpServerConfig>): boolean {
  return typeof s.id === 'string' && s.id.length > 0
    && typeof s.name === 'string' && typeof s.command === 'string';
}

function isValidServerEntry(value: unknown): value is McpServerConfig {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<McpServerConfig>;
  return hasIdentity(s) && isStringArray(s.args) && isStringRecord(s.env)
    && (s.cwd === undefined || typeof s.cwd === 'string')
    && typeof s.enabled === 'boolean';
}

/**
 * 生产侧写入守卫：`add` / `patch` 落盘前必须走这里。
 *
 * 为什么读侧校验（`isValidServerEntry`）不够：`load()` 会**静默过滤**形状非法的条目。
 * 写侧若不拦，一次 `patch(id, { args: 'x' })` 会先成功落盘、API 回 200，下一次任何
 * `load()` 再把该 server 整条剔除 —— 对使用者表现为「配置凭空消失」，且没有任何
 * 一条日志指向那次写入。校验必须发生在生产者；读侧过滤只作纵深（人工编辑的兜底）。
 *
 * 抛错而不是静默丢弃：写入方（controller / 内部调用）必须看到失败，才能把 4xx 交给调用方。
 */
function assertServerFields(fields: Record<string, unknown>, label: string): void {
  const fail = (detail: string): never => {
    throw new Error(`${label} 字段形状非法：${detail}`);
  };
  if ('id' in fields && (typeof fields.id !== 'string' || fields.id.length === 0)) fail('id 必须是非空字符串');
  if ('name' in fields && (typeof fields.name !== 'string' || fields.name.trim().length === 0)) fail('name 必须是非空字符串');
  if ('command' in fields && (typeof fields.command !== 'string' || fields.command.trim().length === 0)) fail('command 必须是非空字符串');
  if ('args' in fields && !isStringArray(fields.args)) fail('args 必须是字符串数组');
  if ('env' in fields && !isStringRecord(fields.env)) fail('env 必须是字符串到字符串的映射');
  if ('cwd' in fields && fields.cwd !== undefined && typeof fields.cwd !== 'string') fail('cwd 必须是字符串或省略');
  if ('enabled' in fields && typeof fields.enabled !== 'boolean') fail('enabled 必须是布尔值');
}

export class McpConfigStore {
  private readonly file: string;

  constructor(filePath?: string) {
    this.file = filePath ?? configPath();
  }

  load(): McpServerConfig[] {
    if (!existsSync(this.file)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as ConfigFile;
      if (!Array.isArray(parsed.servers)) return [];
      // A23-B-2：逐条 schema 校验，畸形条目（人工编辑/旧版本残留）剔除，避免下游 connect 拿到 undefined 崩溃。
      return parsed.servers.filter(isValidServerEntry);
    } catch {
      return [];
    }
  }

  private save(servers: McpServerConfig[]): void {
    const dir = path.dirname(this.file);
    mkdirSync(dir, { recursive: true });
    // R12-4 G3：落盘前取 before（load），after 用入参；审计行记前后名单与数量。
    const before = this.load();
    const beforeIds = before.map((server) => server.id);
    const afterIds = servers.map((server) => server.id);
    // A23-B-1：写临时文件 + rename 原子替换，避免写入中途崩溃留下截断 JSON 导致全量配置丢失。
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify({ servers } satisfies ConfigFile, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.file);
      // R12-4 G3：原子替换成功后追加审计行（actor / 前后 servers 名单与数量 / 配置文件相对路径）。
      appendServiceAudit('mcp-config-save', { before: { count: beforeIds.length, ids: beforeIds }, after: { count: afterIds.length, ids: afterIds }, configFile: path.relative(process.cwd(), this.file) }, 'internal');
    } finally {
      // rename 成功后 tmp 已不存在；异常时清理残留，供下次重试。
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    }
  }

  get(id: string): McpServerConfig | undefined {
    return this.load().find((server) => server.id === id);
  }

  add(config: Omit<McpServerConfig, 'enabled'> & { enabled?: boolean }): McpServerConfig {
    // 生产侧校验：写进去的条目必须能通过 load() 的形状闸，否则下次读盘会静默丢条目。
    assertServerFields(config as unknown as Record<string, unknown>, `add(${config.id})`);
    const servers = this.load();
    if (servers.some((server) => server.id === config.id)) {
      throw new Error(`MCP server already exists: ${config.id}`);
    }
    const entry: McpServerConfig = { ...config, enabled: config.enabled ?? false };
    servers.push(entry);
    this.save(servers);
    return entry;
  }

  patch(id: string, fields: Partial<Omit<McpServerConfig, 'id'>>): McpServerConfig | undefined {
    const servers = this.load();
    const index = servers.findIndex((server) => server.id === id);
    if (index < 0) return undefined;
    // A23-B-4：只接受已知字段白名单，忽略 __proto__ 等注入键（TS 类型运行时不生效）。
    const allowed: ReadonlyArray<keyof McpServerConfig> = ['name', 'command', 'args', 'env', 'cwd', 'enabled'];
    const clean: Partial<McpServerConfig> = {};
    for (const key of allowed) {
      // `key in fields` 会连原型链一起看：Object.create({name:'x'}) 这类入参
      // 能把继承属性写进配置。只接受自有属性。
      if (Object.prototype.hasOwnProperty.call(fields, key)) {
        (clean as Record<string, unknown>)[key] = (fields as Record<string, unknown>)[key];
      }
    }
    // 白名单只保证「键」合法，不保证「值」合法：patch(id,{args:'x'}) 曾能落盘成功、
    // 下一次 load() 再把整条 server 过滤掉（静默丢配置）。值形状在这里拦。
    assertServerFields(clean as Record<string, unknown>, `patch(${id})`);
    servers[index] = { ...servers[index]!, ...clean, id };
    this.save(servers);
    return servers[index];
  }

  remove(id: string): boolean {
    const servers = this.load();
    const next = servers.filter((server) => server.id !== id);
    if (next.length === servers.length) return false;
    this.save(next);
    return true;
  }
}
/*
 * ── 测试运行备注（RSI 审查 NEW10 增补）──────────────────────────────────────
 * 测试目的：
 *   1. 钉住「写侧校验」这条不变式：`add`/`patch` 收到形状非法的字段必须抛错，
 *      且**磁盘上的原条目不得被改动**（防「写入成功、下次 load 静默丢条目」回归）；
 *   2. 钉住读写口径一致：任何能通过 `add`/`patch` 落盘的条目，`load()` 必须能读回；
 *   3. 钉住合法写入不被误杀（守卫不能把 `args: ['-v']` 这类正常值挡掉）。
 * 运行方式（仓库根，二选一）：
 *   · 纯函数层探针：cd server && node --import tsx ../tmp/rsi-probe25.ts
 *   · 判据套件：    cd server && node node_modules/vitest/vitest.mjs run \
 *                     tests/mcp-connector.test.ts --reporter=dot
 * 预期结果：
 *   · probe25 输出 `PASS 18/18`（其中 4 条属于本文件：非法 args / 非法 env /
 *     非法 enabled / 合法 patch 生效）；
 *   · `mcp-connector.test.ts` 现有 28 条中 27 条通过；**第 28 条
 *     「控制器 create：…视图不回显 env」当前为预存红**，与本文件无关：
 *     `src/validators/mcp.schema.ts` 的拒密规则会拒绝该用例的 `env: { SECRET_KEY }`
 *     （已用 `CreateMcpServerSchema.safeParse` 单独复现：`schemaOk=false`）。
 *     修法归属 tests/（人所有）：把用例 env 键改成 `SAFE_KEY` 即可转绿。
 */