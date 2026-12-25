/**
 * Plugins controller — UI 插件的 HTTP 视图。
 *
 * 端点（整组挂 managementGuard，见 plugins.routes.ts）：
 *  - GET    /plugins              列表（**仅自定义插件**；内置插件在 client BUILTIN_PLUGINS）
 *  - POST   /plugins              创建/安装插件（服务端生成 id：custom-<base36>）
 *  - POST   /plugins/import       导入 manifest（调用方自定 id，须过 PLUGIN_ID_RE）
 *  - DELETE /plugins/:id          卸载插件（未知 id → 404）
 *  - PATCH  /plugins/:id/toggle   启用/禁用插件（未知 id → 404）
 *
 * 接线现状（轮 27 实测）：client 的插件是 localStorage 平行实现（client/src/plugins/store.ts），
 * 从不调本组端点 → 5/5 在 `apiConsumers.unreferenced`；本控制器按「已写未接线」登记在
 * CAPABILITY-LEDGER §1。持久化文件缺省 server/config/plugins.json，构造器可注入 configPath。
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Re-define validatePlugin here since client plugins are in a different module
interface UiPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  panels: Array<{
    id: string;
    title: string;
    description?: string;
    items: Array<{ label: string; prompt: string }>;
  }>;
  builtin?: boolean;
}

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{2,40}$/;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s.length > 0 && s.length <= max ? s : null;
}

function validatePlugin(input: unknown): { ok: true; plugin: UiPlugin } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '插件 manifest 必须是 JSON 对象' };
  }
  const raw = input as Record<string, unknown>;
  const id = text(raw.id, 40);
  const name = text(raw.name, 40);
  const description = text(raw.description, 200);
  if (!id || !PLUGIN_ID_RE.test(id)) return { ok: false, error: 'id 必须是 3–40 位 kebab-case' };
  if (!name) return { ok: false, error: 'name 必填（≤40 字）' };
  if (!description) return { ok: false, error: 'description 必填（≤200 字）' };
  if (!Array.isArray(raw.panels) || raw.panels.length === 0 || raw.panels.length > 4) {
    return { ok: false, error: 'panels 需要 1–4 个面板' };
  }

  const panels: UiPlugin['panels'] = [];
  const seenPanelIds = new Set<string>();
  for (const [index, p] of raw.panels.entries()) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      return { ok: false, error: `panels[${index}] 必须是对象` };
    }
    const pr = p as Record<string, unknown>;
    const panelId = text(pr.id, 40);
    const title = text(pr.title, 40);
    if (!panelId || !PLUGIN_ID_RE.test(panelId)) return { ok: false, error: `panels[${index}].id 非法` };
    if (seenPanelIds.has(panelId)) return { ok: false, error: `panel id 重复：${panelId}` };
    seenPanelIds.add(panelId);
    if (!title) return { ok: false, error: `panels[${index}].title 必填` };
    if (!Array.isArray(pr.items) || pr.items.length === 0 || pr.items.length > 12) {
      return { ok: false, error: `panels[${index}].items 需要 1–12 条` };
    }
    const items: UiPlugin['panels'][number]['items'] = [];
    for (const [itemIndex, item] of pr.items.entries()) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: `panels[${index}].items[${itemIndex}] 必须是对象` };
      }
      const ir = item as Record<string, unknown>;
      const label = text(ir.label, 40);
      const prompt = text(ir.prompt, 200);
      if (!label) return { ok: false, error: `panels[${index}].items[${itemIndex}].label 必填` };
      if (!prompt) return { ok: false, error: `panels[${index}].items[${itemIndex}].prompt 必填` };
      items.push({ label, prompt });
    }
    panels.push({
      id: panelId,
      title,
      ...(typeof pr.description === 'string' && pr.description.trim() ? { description: pr.description.trim().slice(0, 200) } : {}),
      items,
    });
  }

  return {
    ok: true,
    plugin: {
      id,
      name,
      version: text(raw.version, 20) ?? '1.0.0',
      description,
      panels,
    },
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PLUGINS_CONFIG_PATH = join(__dirname, '..', '..', 'config', 'plugins.json');

function loadPluginsConfig(configPath: string): { custom: UiPlugin[]; enabled: Record<string, boolean> } {
  try {
    if (existsSync(configPath)) {
      const raw = readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        custom: Array.isArray(parsed.custom) ? parsed.custom : [],
        enabled: parsed.enabled && typeof parsed.enabled === 'object' ? parsed.enabled : {},
      };
    }
  } catch (err) {
    // 插件配置读失败此前静默吞异常（R9 RB-11⑤-2）：降级为空配置可接受，但必须留痕，
    // 否则「插件突然全没了」在日志里查不到任何线索。
    console.warn('[plugins] 读取插件配置失败，降级为空配置:', err instanceof Error ? err.message : String(err));
  }
  return { custom: [], enabled: {} };
}

function persistPlugins(custom: Map<string, UiPlugin>, enabled: Map<string, boolean>, configPath: string): void {
  try {
    const configDir = join(configPath, '..');
    if (!existsSync(configDir)) {
      mkdirSync(configDir, { recursive: true });
    }
    const data = {
      custom: Array.from(custom.values()),
      enabled: Object.fromEntries(enabled),
    };
    writeFileSync(configPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    // R28-C3：写盘失败不再静默吞（此前 `catch {}` → 201 之后重启即丢是观测盲区）。
    // 行为保持不抛出：内存态已生效，不推翻已成功的请求；但必须留痕。
    console.error(`[plugins] 持久化失败（${configPath}）：`, err instanceof Error ? err.message : err);
  }
}

const CreatePluginSchema = z.object({
  name: z.string().min(1).max(40),
  description: z.string().max(200).optional(),
  panels: z.array(
    z.object({
      id: z.string().min(1).max(40).regex(PLUGIN_ID_RE, 'panel id 必须是 3–40 位 kebab-case'),
      title: z.string().min(1).max(40),
      description: z.string().max(200).optional(),
      items: z.array(
        z.object({
          label: z.string().min(1).max(40),
          prompt: z.string().min(1).max(200),
        })
      ).min(1).max(12),
    })
  ).min(1).max(4),
}).strict();

/** 构造器选项：唯一可变的是持久化文件路径（缺省不变；测试注入临时文件，避免写仓库）。 */
export interface PluginsControllerOptions {
  configPath?: string;
}

export class PluginsController {
  private customPlugins: Map<string, UiPlugin> = new Map();
  private enabledPlugins: Map<string, boolean> = new Map();
  private readonly configPath: string;

  constructor(opts: PluginsControllerOptions = {}) {
    this.configPath = opts.configPath ?? PLUGINS_CONFIG_PATH;
    this.enabledPlugins = new Map<string, boolean>();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    const { custom, enabled: enabledMap } = loadPluginsConfig(this.configPath);
    for (const plugin of custom) {
      this.customPlugins.set(plugin.id, plugin);
    }
    for (const [id, enabled] of Object.entries(enabledMap)) {
      this.enabledPlugins.set(id, Boolean(enabled));
    }
  }

  private persist(): void {
    persistPlugins(this.customPlugins, this.enabledPlugins, this.configPath);
  }

  /** 生成当前集合内唯一的自定义插件 id（时间基 + 随机后缀；同毫秒双 create 不再互撞覆盖，R28-C4）。 */
  private nextPluginId(): string {
    for (;;) {
      const id = `custom-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      if (!this.customPlugins.has(id)) return id;
    }
  }

  /** 列表：只回自定义插件（内置插件在 client）；enabled 缺省 true（与 client store 同口径）。 */
  list(_req: Request, res: Response): void {
    const plugins = Array.from(this.customPlugins.values()).map(plugin => ({
      ...plugin,
      enabled: this.enabledPlugins.get(plugin.id) ?? true,
    }));
    res.json({ plugins });
  }

  create(req: Request, res: Response): void {
    const parsed = CreatePluginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', '插件 manifest 校验失败：' +
        parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('；'), 400);
    }

    const id = this.nextPluginId();
    const plugin = {
      id,
      name: parsed.data.name,
      version: '1.0.0',
      description: parsed.data.description ?? '',
      panels: parsed.data.panels,
    };

    this.customPlugins.set(id, plugin);
    this.enabledPlugins.set(id, true);
    this.persist();

    res.status(201).json({ plugin: { ...plugin, enabled: true } });
  }

  remove(req: Request, res: Response): void {
    const id = req.params.id as string;
    if (!id) {
      throw new AppError('VALIDATION_ERROR', '插件 id 不能为空', 400);
    }
    if (!this.customPlugins.has(id)) {
      throw new AppError('PLUGIN_NOT_FOUND', `插件不存在：${id}`, 404);
    }
    this.customPlugins.delete(id);
    this.enabledPlugins.delete(id);
    this.persist();
    res.json({ deleted: true, id });
  }

  toggle(req: Request, res: Response): void {
    const id = req.params.id as string;
    if (!id) {
      throw new AppError('VALIDATION_ERROR', '插件 id 不能为空', 400);
    }
    // 未知 id 必须 fail-closed：旧实现直接 enabledPlugins.set(未知, false) 并落盘 ——
    // 200 假成功 + 把永远 list 不到的键永久写进 plugins.json。
    if (!this.customPlugins.has(id)) {
      throw new AppError('PLUGIN_NOT_FOUND', `插件不存在：${id}`, 404);
    }
    const current = this.enabledPlugins.get(id) ?? true;
    this.enabledPlugins.set(id, !current);
    this.persist();
    res.json({ id, enabled: !current });
  }

  /**
   * 导入 manifest。
   * R28-C2：错误统一走 AppError（VALIDATION_ERROR 400 / PLUGIN_ID_EXISTS 409）——
   * 与 create/remove/toggle 同形状（旧实现回 `{ok:false,error:<string|{code,message}>}`，
   * 调用方无法用同一套错误壳处理；外部 0 消费方 → 收敛无迁移成本）。
   */
  importJson(req: Request, res: Response): void {
    const validation = validatePlugin(req.body);
    if (!validation.ok) {
      throw new AppError('VALIDATION_ERROR', validation.error, 400);
    }
    if (this.customPlugins.has(validation.plugin.id)) {
      throw new AppError('PLUGIN_ID_EXISTS', `插件 id 已存在：${validation.plugin.id}`, 409);
    }
    this.customPlugins.set(validation.plugin.id, validation.plugin);
    this.enabledPlugins.set(validation.plugin.id, true);
    this.persist();
    res.status(201).json({ plugin: { ...validation.plugin, enabled: true } });
  }
}