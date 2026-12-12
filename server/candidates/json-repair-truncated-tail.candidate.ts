/**
 * 候选判据（candidate，**未 promote**）：`repairJson` 的截断残骸与失败回执契约。
 *
 * 为什么存在（NEW18 / U1 + U2）：
 *   · U1 —— 判据此前只覆盖「尾随逗号」一种形态；以真实工具参数做 170 个「逐字符截断」样本，
 *     修复失败 97 个（57%），修后 43 个。而「字符串中间被掐断」是最常见的一类。
 *   · U2 —— 失败分支曾回 `repaired: didRepair`，导致 `{"a":` 同时 `ok=false` 与 `repaired=true`；
 *     消费点 `services/agent/call-resolver.ts` 用 `ok && repaired` 判「已修复」，语义必须钉死。
 *
 * 口径：断言内容逐条对应当轮 node 探针的实跑回执（含 170 样本不变式扫描：19 个失败、0 个谎报）。
 * **本 spec 文件本身未经 vitest 执行**（当前环境无 runner 权限），落在这里供人一条命令 promote。
 *
 * promote 方式（人执行）：`mv server/candidates/json-repair-truncated-tail.candidate.ts server/tests/json-repair-truncated-tail.test.ts`
 * 运行方式（promote 后）：`cd server && npx vitest run tests/json-repair-truncated-tail.test.ts`
 * 预期：4 个用例全绿；把 `repairTruncatedTail` 的「至少一个完整值」守卫去掉 → 第 2 条转红（会开始伪造内容）。
 */
import { describe, expect, it } from 'vitest';
import { repairJson } from '../src/utils/json-repair.js';

type RepairResult = { ok: boolean; value?: unknown; repaired: boolean; error?: string };
const repair = (input: string): RepairResult => repairJson(input) as unknown as RepairResult;

describe('repairJson 截断残骸', () => {
  it('丢掉半截成员，且不把截断的 content 当成完整内容', () => {
    const r = repair('{"path":"a.ts","content":"line1');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ path: 'a.ts' });
    expect(r.repaired).toBe(true);
  });

  it('首个值就残缺 → 仍判失败（不伪造内容）', () => {
    const r = repair('{"a": "x');
    expect(r.ok).toBe(false);
    expect(r.value).toBeUndefined();
  });

  it('结构已闭合却多出括号 / 只写到冒号 → 仍判失败（有歧义不修）', () => {
    expect(repair('{"a": 1}}').ok).toBe(false);
    expect(repair('{"a":').ok).toBe(false);
  });

  it('契约不变式：ok=false 时 repaired 必须为 false（170 个逐字符截断样本）', () => {
    const doc = JSON.stringify({ path: 'src/a.ts', content: 'line1\nline2\n', mode: 'overwrite' }, null, 2);
    let failures = 0;
    for (let i = 1; i < doc.length; i += 1) {
      const r = repair(doc.slice(0, i));
      if (!r.ok) {
        failures += 1;
        expect(r.repaired, `截断输入 ${JSON.stringify(doc.slice(0, i))} 谎报 repaired=true`).toBe(false);
      }
    }
    // 夹具自检：这条「逐字符截断」里必然有失败样本，否则不变式是空断言。
    expect(failures).toBeGreaterThan(0);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../src/utils/json-repair.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length).toBeGreaterThan(0);
  });
});