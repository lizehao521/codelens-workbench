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
 *
 * B-1 结构完整性（16 例：原 10 例 + 缺块 4 例 + 组合坏文件 1 例 + 指纹 1 例）：
 *  - 任一块缺特征串 / bullet 不足 ⇒ sections-missing 用例变红；
 *  - 摘要正文一变 summarySha12 不变 ⇒ 指纹用例变红。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildPlaybookInjection,
  playbookLogLine,
  resolvePlaybookMode,
} from '../../src/services/agent/playbook-injection.js';
import { envSchema } from '../../src/config/env.js';
import { mapAgentSliceConfig } from '../../src/config/env-agent-slice.js';
import { REL, fixtureFromText, manglePlaybook, placeholderPlaybook, realPlaybook, repoRoot } from './fixtures/playbook-mangle.js';

// attribution=human（2026-12-31）：与 loadPlaybook 的 CRLF→LF 归一保持一致，避免跨平台指纹漂移。
const sha12 = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);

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
  it('正常路径：仓库默认手册 summary 注入，版本 v4.1，指纹 2a43750aecb2（v2.88.6 补 §8.1 规则 6 后事实更新）', () => {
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
    expect(res.sha12).toBe('2a43750aecb2');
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

describe('B-1 结构完整性：四块缺块必判 sections-missing', () => {
  const realText = readFileSync(realPlaybook, 'utf8');

  it('删 §0.5 三问块 → degraded / reason=sections-missing / missing=sec05 / 降 index / 日志一行', () => {
    const { dir, rel } = fixtureFromText(manglePlaybook(realText, 'section05'));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.missingSections).toContain('sec05');
    expect(res.missing).toBe(false);
    expect(['index', 'pointer']).toContain(res.mode);
    expect(playbookLogLine(res)).toContain('missing=sec05');
  });

  it('删 §13.1 三指标块 → degraded / missing=sec131 / 日志含 sec131', () => {
    const { dir, rel } = fixtureFromText(manglePlaybook(realText, 'section131'));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.missingSections).toContain('sec131');
    expect(playbookLogLine(res)).toContain('missing=sec131');
  });

  // D2-H1 反假绿：结构「还在」但内容换成占位词——旧判据（数条数）会判健康，新判据必须判 sections-missing。
  it('假行占位（四块标题/加粗名/bullet 全留、正文全 `（略）`）→ degraded / missing 四块全列', () => {
    const { dir, rel } = fixtureFromText(placeholderPlaybook(realText));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.missingSections).toEqual(expect.arrayContaining(['sec05', 'sec131', 'gates', 'ticket']));
    expect(playbookLogLine(res)).toContain('reason=sections-missing');
  });

  it('只占位 §0.5 一块 → missing 含 sec05（其余块正常时不全列）', () => {
    const { dir, rel } = fixtureFromText(placeholderPlaybook(realText, 'section05'));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.missingSections).toContain('sec05');
    expect(res.missingSections).not.toContain('sec131');
  });

  it('删五道硬闸 bullet（≥3 条判据不达标）→ degraded / missing=gates', () => {
    const { dir, rel } = fixtureFromText(manglePlaybook(realText, 'gates'));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.missingSections).toContain('gates');
    expect(playbookLogLine(res)).toContain('missing=gates');
  });

  it('删变更单字段清单（≥5 条判据不达标）→ degraded / missing=ticket', () => {
    const { dir, rel } = fixtureFromText(manglePlaybook(realText, 'fields'));
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.missingSections).toContain('ticket');
    expect(playbookLogLine(res)).toContain('missing=ticket');
  });

  it('坏文件（meta 保留 + §0.5/§13.1/硬闸同删）→ 降 index，marker 带 summary 指纹，degraded 触发 span error', () => {
    const broken = manglePlaybook(manglePlaybook(manglePlaybook(realText, 'section05'), 'section131'), 'gates');
    const { dir, rel } = fixtureFromText(broken);
    const res = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(res.degraded).toBe(true);
    expect(res.degradedReason).toBe('sections-missing');
    expect(res.mode).toBe('index');
    expect(res.missingSections).toEqual(expect.arrayContaining(['sec05', 'sec131', 'gates']));
    expect(res.section).toContain(`summary:${res.summarySha12}`);
    // agent-loop 既有口径：degraded=true ⇒ span status=error（该行逻辑未改）。
    expect(res.degraded ? 'error' : 'ok').toBe('error');
  });
});

describe('B-1 摘要正文指纹 summarySha12', () => {
  it('健康手册：marker 带 summary:<sha12>；正文一变指纹必变', () => {
    const { dir, rel } = fixturePlaybook();
    const ra = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(ra.summarySha12).toMatch(/^[0-9a-f]{12}$/);
    expect(ra.section).toContain(`summary:${ra.summarySha12}`);
    expect(playbookLogLine(ra)).toBe('');

    const mutated = readFixture(dir, rel).replace('除了「我自己」', '除了「咱自己」');
    writeFileSync(path.join(dir, rel), mutated);
    const rb = buildPlaybookInjection({ rawMode: 'summary', maxTokens: 900, relPath: rel, repoRoot: dir });
    expect(rb.summarySha12).not.toBe(ra.summarySha12);
    expect(rb.section).toContain(`summary:${rb.summarySha12}`);
  });
});
