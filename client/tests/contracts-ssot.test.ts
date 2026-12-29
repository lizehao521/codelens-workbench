/**
 * 批次 2.2「契约单一来源」—— 客户端消费契约 + 编译期/静态防回退判据。
 *
 * 背景：跨端共享类型/常量已收口到 `server/src/types/contracts/`（纯类型/常量，无运行时依赖），
 * 客户端通过 tsconfig `paths` 的 `@contracts/*` 以 type-only 方式引用：
 *  - `session.ts`：ChannelMode / ThinkingLevel / PatchSessionInput（含 title/provider/model/thinkingLevel/project）；
 *  - `agent-stream.ts`：AgentStreamRequest（含 rsiMeasure / rsiMeasureSamples / writeScope 与槽位字段）；
 *  - `slots.ts`：SlotConfig / SlotUsageSummary / ReasonerUsageSummary / RunDegradedSlot 等。
 * 旧实现里 `orchestration.ts` 用 `declare module './index'` 打补丁、`index.ts` 内联联合与手写
 * `AgentStreamRequest`、`patchSession` 带幽灵字段 `channelMode`（服务端 PatchSessionSchema 无此字段，只发它会 400）。
 *
 * 本文件断言：
 *  a. 编译期：`channelMode` 不再属于 patchSession 的入参（幽灵字段被移除，@ts-expect-error 若失效 tsc 会红）；
 *  b. 编译期：原 declare module 补的字段已直接并入接口 / 契约；
 *  c. 运行时：思考档位常量与归一化行为不变；
 *  d. 静态：源码中不得回退到 declare module / 内联 channelMode 联合 / patchSession channelMode。
 *
 * 运行：
 *   cd client && npx tsc --noEmit
 *   cd client && node node_modules/vitest/vitest.mjs run tests/contracts-ssot.test.ts
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PatchSessionInput } from '@contracts/session';
import { CHANNEL_MODES } from '@contracts/session';
import type { AgentStreamRequest, RunReport, ServerSession } from '../src/types';
import { sanitizeSettings } from '../src/lib/storage';
import {
  DEFAULT_THINKING_LEVEL,
  THINKING_LEVELS,
  normalizeThinkingLevel,
} from '../src/types/orchestration';
import { patchSession } from '../src/services/api-sessions';

// ── a. 编译期钉死幽灵字段 ─────────────────────────────────────
// channelMode 不在 PatchSessionInput（服务端 PatchSessionSchema 无此字段）。
// 若有人在契约里把 channelMode 加回可更新字段，@ts-expect-error 会变成「未使用」并让 tsc 失败。
// @ts-expect-error channelMode 不在 PatchSessionInput（服务端 PatchSessionSchema 无此字段）
const ghost: Parameters<typeof patchSession>[1] = { channelMode: 'native' };
const legalRename: Parameters<typeof patchSession>[1] = { title: 'x' };
const legalPatch: PatchSessionInput = { provider: 'deepseek', model: 'deepseek-chat', thinkingLevel: 1, project: '默认' };

// ── b. 编译期钉死已并入的字段（不再靠 declare module） ────────
type SessionExtraFields = Pick<ServerSession, 'thinkingLevel' | 'project' | 'summary'>;
const sessionExtra: SessionExtraFields = {
  thinkingLevel: 1,
  project: '默认',
  summary: { at: 1_700_000_000_000, text: '规则式摘要' },
};

// RunReport 直接并入 slotCost / degradedSlots（索引访问类型级钉死）。
const reportSlotCost: RunReport['slotCost'] = {
  refine: { promptTokens: 10, completionTokens: 4, calls: 1, durationMs: 120 },
  reasoner: { promptTokens: 12, completionTokens: 6, calls: 1, durationMs: 150, degraded: false },
  execute: { promptTokens: 100, completionTokens: 50 },
};
const reportDegradedSlots: RunReport['degradedSlots'] = [{ slot: 'refine', reason: 'timeout' }];

// AgentStreamRequest 来自 @contracts/agent-stream：补齐客户端此前缺的 rsi* / writeScope，
// 以及旧 declare module 补丁里的槽位字段。
type RequestPinnedFields = Pick<
  AgentStreamRequest,
  'rsiMeasure' | 'rsiMeasureSamples' | 'writeScope' | 'refineModel' | 'reasonerApiKey'
>;
const requestPinned: RequestPinnedFields = {
  rsiMeasure: true,
  rsiMeasureSamples: 1,
  writeScope: { allow: ['src/'] },
  refineModel: 'deepseek-chat',
  reasonerApiKey: 'sk-test',
};

describe('a. 编译期：patchSession 幽灵字段 channelMode 已移除', () => {
  it('负向夹具（@ts-expect-error）仍存在且只含 channelMode', () => {
    expect(ghost).toEqual({ channelMode: 'native' });
    expect(Object.keys(ghost)).toEqual(['channelMode']);
  });

  it('正向赋值 { title } 合法（现有调用方 serverSessionStore 不受影响）', () => {
    expect(legalRename).toEqual({ title: 'x' });
    expect(legalPatch.thinkingLevel).toBe(1);
    expect(legalPatch).not.toHaveProperty('channelMode');
  });
});

describe('b. 编译期：并入字段与契约字段可用', () => {
  it('ServerSession 直接带 thinkingLevel / project / summary', () => {
    expect(sessionExtra.thinkingLevel).toBe(1);
    expect(sessionExtra.project).toBe('默认');
    expect(sessionExtra.summary).toEqual({ at: 1_700_000_000_000, text: '规则式摘要' });
  });

  it('RunReport 直接带 slotCost / degradedSlots', () => {
    expect(reportSlotCost?.execute).toEqual({ promptTokens: 100, completionTokens: 50 });
    expect(reportSlotCost?.reasoner?.degraded).toBe(false);
    expect(reportDegradedSlots).toEqual([{ slot: 'refine', reason: 'timeout' }]);
  });

  it('AgentStreamRequest 含 rsiMeasure / rsiMeasureSamples / writeScope / refineModel / reasonerApiKey', () => {
    expect(requestPinned.rsiMeasure).toBe(true);
    expect(requestPinned.rsiMeasureSamples).toBe(1);
    expect(requestPinned.writeScope).toEqual({ allow: ['src/'] });
    expect(requestPinned.refineModel).toBe('deepseek-chat');
    expect(requestPinned.reasonerApiKey).toBe('sk-test');
  });
});

describe('c. 运行时：思考档位常量与归一化', () => {
  it('THINKING_LEVELS 恰好四档（0/1/2/3）', () => {
    expect(THINKING_LEVELS).toHaveLength(4);
    expect(THINKING_LEVELS.map((l) => l.level)).toEqual([0, 1, 2, 3]);
    expect(THINKING_LEVELS.filter((l) => l.isDefault)).toHaveLength(1);
    expect(THINKING_LEVELS.find((l) => l.isDefault)?.level).toBe(1);
  });

  it('DEFAULT_THINKING_LEVEL === 1', () => {
    expect(DEFAULT_THINKING_LEVEL).toBe(1);
  });

  it('normalizeThinkingLevel：非法 99 回退默认 1；0 保持 0', () => {
    expect(normalizeThinkingLevel(99)).toBe(1);
    expect(normalizeThinkingLevel(0)).toBe(0);
    expect(normalizeThinkingLevel(undefined)).toBe(1);
    expect(normalizeThinkingLevel('2')).toBe(1);
  });
});

// vmThreads 池下 import.meta.url 不是 file: scheme；按 cwd 兼容「cd client」与「仓库根目录」。
function findClientRoot(): string {
  const candidate = [resolve(process.cwd()), resolve(process.cwd(), 'client')].find((p) =>
    existsSync(resolve(p, 'src', 'types', 'index.ts')),
  );
  if (!candidate) throw new Error(`找不到 client 根目录（cwd=${process.cwd()}）`);
  return candidate;
}

function walkClientTs(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) walkClientTs(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('d. 静态防回退：契约引用与禁止项', () => {
  const clientRoot = findClientRoot();
  const readSrc = (rel: string): string => readFileSync(resolve(clientRoot, rel), 'utf8');
  const orchestrationSrc = readSrc('src/types/orchestration.ts');
  const indexSrc = readSrc('src/types/index.ts');
  const apiSessionsSrc = readSrc('src/services/api-sessions.ts');

  it('orchestration.ts 引用 @contracts/ 且不再有 declare module', () => {
    expect(orchestrationSrc).toMatch(/from\s+['"]@contracts\/session['"]/);
    expect(orchestrationSrc).toMatch(/from\s+['"]@contracts\/slots['"]/);
    expect(orchestrationSrc).not.toMatch(/\bdeclare\s+module\b/);
  });

  it('index.ts 不再有 declare module 与旧内联 channelMode 联合', () => {
    expect(indexSrc).not.toMatch(/\bdeclare\s+module\b/);
    expect(indexSrc).not.toMatch(/channelMode\??\s*:\s*['"]auto['"]/);
    expect(indexSrc).toMatch(/from\s+['"]@contracts\/agent-stream['"]/);
    expect(indexSrc).toMatch(/from\s+['"]@contracts\/session['"]/);
  });

  it('api-sessions.ts 不含幽灵字段 channelMode，且 patchSession 用契约入参', () => {
    expect(apiSessionsSrc).not.toMatch(/\bchannelMode\b/);
    expect(apiSessionsSrc).toContain('PatchSessionInput');
    expect(apiSessionsSrc).toMatch(/from\s+['"]@contracts\/session['"]/);
  });

  it('client/src 全量扫描：不存在 declare module 声明合并补丁', () => {
    const files = walkClientTs(resolve(clientRoot, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files
      .filter((file) => /\bdeclare\s+module\b/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(clientRoot.length));
    expect(offenders, `客户端不得再用 declare module 打补丁：\n${offenders.join('\n')}`).toEqual([]);
  });

  it('storage.ts 的通道白名单直接消费契约 CHANNEL_MODES（不再手抄）', () => {
    const storageSrc = readSrc('src/lib/storage.ts');
    expect(storageSrc).toMatch(/import\s*\{\s*CHANNEL_MODES\s*\}\s*from\s+['"]@contracts\/session['"]/);
    // 运行时契约数组确为三值，且 storage 的白名单与契约等价
    expect([...CHANNEL_MODES]).toEqual(['auto', 'native', 'react']);
    for (const mode of CHANNEL_MODES) {
      expect(sanitizeSettings({ channelMode: mode }).channelMode, `storage 应接受 ${mode}`).toBe(mode);
    }
  });
});
