/**
 * R11 · v4.1 手册运行时注入（`playbook-injection.ts`）纯模块契约。
 *
 * 被钉死的不变量（对应契约 §3 四条判据 + 正常路径 + 预算边界）：
 *   C1 开：summary 段含 §0.5 三问（谁用 / 不用会怎样）与 §13.1 三指标
 *        （主动自用频次 / 维护成本 / 外部使用方）；关：空段 + `playbook-inject:off` 日志。
 *   C2 超预算：整段替换到更短档位（index → pointer），绝不切出半句话；估算 token ≤ 预算。
 *   C3 段首 sha12 == 文件实算 sha256 前 12 位；改文件后指纹随之更新。
 *   C4 非法开关值回落 summary + invalidValue 留痕；缺文件 → missing 空段，进程不崩。
 *
 * 突变点（任一处改回去，对应用例立刻变红）：
 *  - 摘要不再提取 §0.5 / §13.1 行 ⇒ C1 变红；
 *  - 超预算时按字符截断字符串 ⇒ C2「完整句结尾」变红；
 *  - sha12 取静态值或文件改动后不重算 ⇒ C3 变红；
 *  - 非法值抛穿配置解析 ⇒ C4a 变红；缺文件抛错 ⇒ C4b 变红。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPlaybookInjection,
  playbookLogLine,
  resolvePlaybookMode,
} from '../../src/services/agent/playbook-injection.js';
import { envSchema } from '../../src/config/env.js';
import { mapAgentSliceConfig } from '../../src/config/env-agent-slice.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const realPlaybook = path.join(repoRoot, 'docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md');
const REL = path.join('docs', 'agent', 'CODELENS-EVOLUTION-PLAYBOOK-v4.md');

const sha12 = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** 临时仓夹具：复制真实手册到独立目录，避免测试间 mtime 缓存串味。 */
function fixturePlaybook(): { dir: string; rel: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'playbook-'));
  mkdirSync(path.join(dir, 'docs', 'agent'), { recursive: true });
  copyFileSync(realPlaybook, path.join(dir, REL));
  return { dir, rel: REL };
}

const readFixture = (dir: string, rel: string): string => readFileSync(path.join(dir, rel), 'utf8');

const SUMMARY_FEATURES = ['谁用', '不用会怎样', '主动自用频次', '维护成本', '外部使用方'];

describe('R11 手册注入 · C1 开关与特征串', () => {
  it('C1 开（summary）：摘要段含 §0.5 三问与 §13.1 三指标特征串，≤900 token', () => {
    const { dir, rel } = fixturePlaybook();
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.missing).toBe(false);
    expect(res.mode).toBe('summary');
    for (const s of SUMMARY_FEATURES) expect(res.section).toContain(s);
    expect(res.section).toContain('playbook:');
    expect(res.estTokens).toBeLessThanOrEqual(900);
  });

  it('C1 关（off）：空段，不含特征串，日志为 playbook-inject:off', () => {
    const { dir, rel } = fixturePlaybook();
    const res = buildPlaybookInjection({ rawMode: 'off', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.section).toBe('');
    expect(res.mode).toBe('off');
    expect(playbookLogLine(res)).toBe('playbook-inject:off');
    for (const s of SUMMARY_FEATURES) expect(res.section).not.toContain(s);
  });
});

describe('R11 手册注入 · C2 预算降级（不切半句话）', () => {
  it('超 token 上限 → 整段替换到更短档位，以完整句结尾且不超预算', () => {
    const { dir, rel } = fixturePlaybook();
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 200, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(['over-budget', 'index-over-budget']).toContain(res.degradedReason);
    expect(['index', 'pointer']).toContain(res.mode);
    expect(res.estTokens).toBeLessThanOrEqual(200);
    const trimmed = res.section.trimEnd();
    expect(trimmed.length).toBeGreaterThan(0);
    expect(['。', '！', '？', '」', '）'].some((ch) => trimmed.endsWith(ch))).toBe(true);
    expect(trimmed).not.toMatch(/…$/);
  });

  it('预算边界：index 仍超限 → 单行指针档（完整句，reason=index-over-budget）', () => {
    const { dir, rel } = fixturePlaybook();
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 100, relPath: rel, repoRoot: dir });
    expect(res.mode).toBe('pointer');
    expect(res.degradedReason).toBe('index-over-budget');
    expect(res.estTokens).toBeLessThanOrEqual(100);
    expect(res.section.trimEnd().endsWith('。')).toBe(true);
  });
});

describe('R11 手册注入 · C3 指纹钉住', () => {
  it('段首 sha12 等于文件实算值；改文件后指纹随之更新', () => {
    const { dir, rel } = fixturePlaybook();
    const res1 = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res1.sha12).toBe(sha12(readFixture(dir, rel)));
    expect(res1.section).toContain(`sha256:${res1.sha12}`);

    // 改一行手册、不动 meta；指纹必须跟着新内容走（旧标识钉不住即 FAIL）。
    const mutated = readFixture(dir, rel).replace('## 0.5', '## 0.5（修订）');
    writeFileSync(path.join(dir, rel), mutated);
    const res2 = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res2.sha12).toBe(sha12(mutated));
    expect(res2.section).toContain(`sha256:${res2.sha12}`);
  });
});

describe('R11 手册注入 · C4 非法值与缺文件', () => {
  it('C4a 开关非法值 → 回落 summary + invalidValue 留痕，进程不崩', () => {
    const { dir, rel } = fixturePlaybook();
    const res = buildPlaybookInjection({ rawMode: 'garbage', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.invalidValue).toBe(true);
    expect(res.resolvedMode).toBe('summary');
    expect(res.section).not.toBe('');
    expect(playbookLogLine(res)).toContain('invalid-value');
  });

  it('C4b 手册缺失 → missing 留痕、空段，不抛错', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'playbook-missing-'));
    const res = buildPlaybookInjection({
      rawMode: 'summary',
      maxTokens: 900,
      relPath: 'docs/agent/nope.md',
      repoRoot: dir,
    });
    expect(res.missing).toBe(true);
    expect(res.section).toBe('');
    expect(playbookLogLine(res)).toContain('playbook-inject:missing');
  });
});

describe('R11 手册注入 · 正常路径与 env 映射', () => {
  it('正常路径：仓库默认手册 summary 注入，版本 v4.1，指纹 fbd972902907', () => {
    const res = buildPlaybookInjection({
      rawMode: 'summary',
      maxTokens: 900,
      relPath: REL,
      repoRoot,
    });
    expect(res.missing).toBe(false);
    expect(res.mode).toBe('summary');
    expect(res.chars).toBeGreaterThan(0);
    expect(res.estTokens).toBeLessThanOrEqual(900);
    expect(res.version).toBe('v4.1');
    expect(res.sha12).toBe('fbd972902907');
  });

  it('resolvePlaybookMode：off/summary/full 合法；garbage 回落 summary 且标 invalid', () => {
    expect(resolvePlaybookMode('off').mode).toBe('off');
    expect(resolvePlaybookMode('full').mode).toBe('full');
    const r = resolvePlaybookMode('garbage');
    expect(r.mode).toBe('summary');
    expect(r.invalid).toBe(true);
  });

  it('env 默认值：MAX_TOKENS=900；越界/非数字回落 900；非法开关原样保留给消费侧回落', () => {
    const cfg = mapAgentSliceConfig(envSchema.parse({}));
    expect(cfg.agentPlaybookMaxTokens).toBe(900);
    expect(cfg.agentPlaybookInject).toBe('summary');
    expect(cfg.agentPlaybookPath).toBe(REL.split(path.sep).join('/'));

    const bad = mapAgentSliceConfig(
      envSchema.parse({ AGENT_PLAYBOOK_MAX_TOKENS: 'abc', AGENT_PLAYBOOK_INJECT: 'garbage' }),
    );
    expect(bad.agentPlaybookMaxTokens).toBe(900);
    expect(bad.agentPlaybookInject).toBe('garbage');
  });
});
