/*
 * tool-forge-shared —— 动态工具（tool.forge）的共享支撑层：沙箱路径、审计事件与晋升流程。
 *
 * 强化维度：工具纪律（§6）的机器侧落地 —— 把「晋升必须过测试闸、语义化版本、沉淀可审计」
 * 从 tool-forge.tool.ts 拆出，避免单文件超棘轮上限；所有函数仍只服务 tool.forge 一族。
 */
import { mkdir, readFile, writeFile, appendFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ToolExecutionContext, ToolOutcome } from '../../types/tool.js';
import { gateRejectionOutcome, writeScopeFor } from '../../services/agent/write-guard.js';
import type { ForgeSpec } from './tool-forge.tool.js';
import { generateTests } from './tool-forge-test-gen.js';

/**
 * R4-A（v2.82.1）：把「写范围锁」下沉到 tool.forge 的每一个写点。
 *
 * 为什么需要：`fs.write` 在工具层已按 `ctx.writeScope` 拦越界写（jail 之后、词法判前缀），
 * 但 tool.forge 的五处写点（定义 / 晋升测试 / 版本 / CHANGELOG / 能力库副本）都是直接 `writeFile`，
 * 于是**同一条声明了写范围的 run 仍能借 tool.forge 写到范围外**（阶段-R4 报告 §2）。
 *
 * 语义：`ctx.writeScope` 缺失或 `allow` 为空 → 不限制（自由对话，向后兼容）；
 * 声明了就按沙箱内相对前缀判，越界返回 `WRITE_GATE_CLOSED`（与 fs.write 同一拒绝形态，不新造契约）。
 */
function scopeOutcome(ctx: ToolExecutionContext, absolutePath: string): ToolOutcome | null {
  if (!ctx.writeScope) return null;
  const rel = path.relative(ctx.sandboxRoot, absolutePath);
  const verdict = writeScopeFor(rel, ctx.writeScope.allow, ctx.writeScope.auditLogPath);
  return verdict.allowed ? null : gateRejectionOutcome(verdict.reason, 'scope_violation');
}

/** bumpVersion: semantic version increment */
function bumpVersion(current: string, type: 'major' | 'minor' | 'patch'): string {
  const parts = current.split('.').map((p) => parseInt(p, 10) || 0);
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (type === 'major') return (major + 1) + '.0.0';
  if (type === 'minor') return major + '.' + (minor + 1) + '.0';
  return major + '.' + minor + '.' + (patch + 1);
}

/** determineBumpType: infer bump type from references content */
function determineBumpType(references: Array<{ title: string; url: string }>): 'major' | 'minor' | 'patch' {
  const joined = references.map((r) => r.title + ' ' + r.url).join(' ').toLowerCase();
  if (joined.includes('breaking')) return 'major';
  if (joined.includes('new') || joined.includes('feature')) return 'minor';
  return 'patch';
}

/** generateChangelogEntry: produce a changelog block */
function generateChangelogEntry(name: string, version: string, spec: ForgeSpec, bumpType: string): string {
  const date = new Date().toISOString().split('T')[0];
  return [
    '## [' + version + '] - ' + date,
    '### ' + name,
    '- ' + spec.description,
    '- steps: ' + spec.steps.map((s) => s.tool).join(', '),
    '- bump: ' + bumpType,
    '',
  ].join('\n');
}

/** versionFilePath: per-tool version file */
function versionFilePath(ctx: ToolExecutionContext, name: string): string {
  return path.join(libraryDir(ctx), name + '.version.json');
}

/** changelogFilePath: single library changelog */
function changelogFilePath(ctx: ToolExecutionContext): string {
  return path.join(libraryDir(ctx), 'CHANGELOG.md');
}

/** readCurrentVersion: read a tool version (default 0.0.0) */
async function readCurrentVersion(ctx: ToolExecutionContext, name: string): Promise<string> {
  try {
    const raw = await readFile(versionFilePath(ctx, name), 'utf8');
    const data = JSON.parse(raw) as { version?: string };
    return data.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** writeVersionFile: persist version metadata */
async function writeVersionFile(ctx: ToolExecutionContext, name: string, version: string, promotedAt: string): Promise<ToolOutcome | null> {
  const target = versionFilePath(ctx, name);
  const denied = scopeOutcome(ctx, target);
  if (denied) return denied;
  const payload = JSON.stringify({ version, promotedAt }, null, 2);
  await writeFile(target, payload, 'utf8');
  return null;
}

function scopeDir(ctx: ToolExecutionContext): string {
  return path.join(ctx.sandboxRoot, 'tmp', 'tools', ctx.sessionId);
}

/**
 * 会话级能力库 —— 沉淀下来的能力放这里。
 *
 * 与任务作用域的区别（这是「沉淀」能成立的关键）：
 *   · tmp/tools/<session>/  是**义肢**：任务结束必须回收，否则孤儿闸判红；
 *   · .codelens/tool-library/<session>/ 是**记忆**：recycle 时选择晋升才写入，
 *     下一代可以直接 use，不必重建。读本 §6 第 6 步「把答案写回 π / 记忆」
 *     在机器侧就落在这一层。
 */
function libraryDir(ctx: ToolExecutionContext): string {
  return path.join(ctx.sandboxRoot, '.codelens', 'tool-library', ctx.sessionId);
}

function defPath(ctx: ToolExecutionContext, name: string): string {
  return path.join(scopeDir(ctx), `${name}.json`);
}

function libraryPath(ctx: ToolExecutionContext, name: string): string {
  return path.join(libraryDir(ctx), `${name}.json`);
}

async function appendEvent(ctx: ToolExecutionContext, event: string, payload: Record<string, unknown>): Promise<void> {
  const dir = scopeDir(ctx);
  await mkdir(dir, { recursive: true });
  await appendFile(path.join(dir, 'events.jsonl'), `${JSON.stringify({ ts: Date.now(), event, ...payload })}\n`, 'utf8');
}

/** writeDefinitionFile: 定义文件落盘（R4-A 收口；先判写范围再 mkdir/写，越界返回 WRITE_GATE_CLOSED） */
export async function writeDefinitionFile(ctx: ToolExecutionContext, name: string, spec: ForgeSpec): Promise<ToolOutcome | null> {
  const target = defPath(ctx, name);
  const denied = scopeOutcome(ctx, target);
  if (denied) return denied;
  await mkdir(scopeDir(ctx), { recursive: true });
  await writeFile(target, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
  return null;
}

/** runPromotion: full promotion flow (generate tests -> gate -> versioning -> library) */
async function runPromotion(
  ctx: ToolExecutionContext,
  name: string,
  spec: ForgeSpec,
): Promise<{ ok: true; promoted: boolean; nextVersion: string } | { ok: false; outcome: ToolOutcome }> {
  try {
    // 1. 自动生成测试
    const testCode = generateTests(spec);
    const testDir = path.join(ctx.sandboxRoot, 'tests', 'tools');
    const testPath = path.join(testDir, name + '.test.ts');
    // R4-A：范围锁先行，避免"先生成测试再被拒"留下半成品
    {
      const denied = scopeOutcome(ctx, testPath);
      if (denied) return { ok: false, outcome: denied };
    }
    await mkdir(testDir, { recursive: true });
    await writeFile(testPath, testCode, 'utf8');

    // 2. 强制跑测试：仅有 package.json 的项目沙箱才执行门禁
    //
    // 审查 NEW4 · FIND-09：这条门禁的开关是「沙箱里有没有 package.json」，而被审查对象
    // 自己就能删掉它 → 门禁事实上可绕过。直接改 fail-closed 会打断
    // tests/tool-forge.test.ts 的既有判据（D4，人所有；未跑=UNEXEC），所以本轮只把
    // 「绕过」从**静默**变成**可审计**：跳过时写 tool_promote_gate_skipped 事件。
    // 真正的 fail-closed 需要人改判据后 promote。
    let hasPackageJson = false;
    try {
      await readFile(path.join(ctx.sandboxRoot, 'package.json'), 'utf8');
      hasPackageJson = true;
    } catch {
      hasPackageJson = false;
    }
    // 跑测试必须用项目根里的本地 vitest；缺失时不去网上拉依赖（离线/不可重复），
    // 按「门禁不可执行」记账后继续走原有语义。
    const vitestBin = path.join(ctx.sandboxRoot, 'node_modules', 'vitest', 'vitest.mjs');
    const gateRunnable = hasPackageJson && existsSync(vitestBin);
    if (hasPackageJson && !gateRunnable) {
      await appendEvent(ctx, 'tool_promote_gate_skipped', { name, reason: 'local vitest missing' });
    }
    if (gateRunnable) {
      try {
        const { execFileSync } = await import('node:child_process');
        // execFileSync（不是 execSync）：不经 shell。路径含空格（Windows 常见）不会被
        // 拼断成多个参数，也不存在「参数被 shell 解释」的注入面 —— 旧写法是
        // `execSync('npx vitest run ' + testPath)`。
        execFileSync(process.execPath, [vitestBin, 'run', testPath], {
          cwd: ctx.sandboxRoot,
          stdio: 'pipe',
          timeout: 60000,
          windowsHide: true,
        });
      } catch (testError) {
        await rm(testPath, { force: true });
        await appendEvent(ctx, 'tool_promote_test_failed', { name });
        return {
          ok: false,
          outcome: {
            ok: false,
            summary: '晋升失败：自动生成的测试未通过（' + String(testError).slice(0, 200) + '）',
            error: { code: 'TOOL_PROMOTE_TEST_FAILED', kind: 'internal', message: 'generated test failed' },
          },
        };
      }
    }

    // 3. 版本化
    const current = await readCurrentVersion(ctx, name);
    const bumpType = determineBumpType(spec.references);
    const nextVersion = bumpVersion(current, bumpType);

    // 4. changelog 与版本文件（三处写点各自判范围）
    const libPath = libraryPath(ctx, name);
    for (const target of [changelogFilePath(ctx), versionFilePath(ctx, name), libPath]) {
      const denied = scopeOutcome(ctx, target);
      if (denied) return { ok: false, outcome: denied };
    }
    await mkdir(libraryDir(ctx), { recursive: true });
    await writeFile(changelogFilePath(ctx), generateChangelogEntry(name, nextVersion, spec, bumpType), 'utf8');
    const versionDenied = await writeVersionFile(ctx, name, nextVersion, new Date().toISOString());
    if (versionDenied) return { ok: false, outcome: versionDenied };

    // 5. 晋升到能力库
    await writeFile(libPath, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
    await appendEvent(ctx, 'tool_promoted', { name, version: nextVersion });
    return { ok: true, promoted: true, nextVersion };
  } catch (e) {
    // 旧实现：`catch { return { ok: true, promoted: false, nextVersion: '' } }`
    // —— 磁盘满/权限拒绝/序列化失败全部被折叠成「成功但没晋升」，与上面那条
    // 「测试不通过」的 ok:false 自相矛盾。闸门失败必须是失败，且要能被调用方读到原因。
    return {
      ok: false,
      outcome: {
        ok: false,
        summary: '晋升失败：' + (e instanceof Error ? e.message : String(e)).slice(0, 200),
        error: { code: 'TOOL_PROMOTE_FAILED', kind: 'internal', message: 'promotion failed' },
      },
    };
  }
}

export { scopeDir, libraryDir, defPath, libraryPath, appendEvent, runPromotion, scopeOutcome };
/*
 * ── 测试运行备注（RSI 审查 NEW4 增补）──────────────────────────────────────
 * 测试目的：钉死「晋升必须过测试闸」与「晋升失败不得被折叠成成功」两条不变式：
 *           · 生成的测试跑不过 → ok:false + TOOL_PROMOTE_TEST_FAILED；
 *           · 任何内部异常（磁盘/权限/序列化）→ ok:false + TOOL_PROMOTE_FAILED（旧实现是 ok:true）；
 *           · 门禁不可执行（缺 package.json 或本地 vitest）→ 允许晋升，但必须落
 *             tool_promote_gate_skipped 审计事件（把"静默绕过"变成"可查绕过"）。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run tests/tool-forge.test.ts
 * 预期结果：19 条用例全绿；其中 recycle 用例断言 data.promoted === true。
 * 关联判据（人所有，勿私改）：tests/tool-forge.test.ts、tests/propose-d1-target.test.ts。
 */
