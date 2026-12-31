/**
 * 判据 · 探针模型选取（R137-C1 · 轮 137 自己 RSI 进化自己）。
 *
 * 靶区：server/scripts/lib/dispatch-fidelity.mjs#pickProbeModel + self-upgrade-loop.ts preflightUpstream 接线。
 * 与 dispatch-channel-fidelity.test.ts 同族（它锁「换模型候选必须是上游真实服务的 ID」），
 * 本文件锁「chat 探针本身也不得拿 /models 已证明不存在的名字去探」。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/probe-model-selection.test.ts
 */
import { describe, expect, it } from 'vitest';
import { pickProbeModel } from '../../scripts/lib/dispatch-fidelity.mjs';
describe('探针模型选取：chat 探针不得用一个 /models 已证明不存在的名字（R137-C1）', () => {
  // 现场（2026-12-31，轮 137 实查 magpie /v1/models）：上游只服务 group/group 与
  // zcode/GLM-5.4-Trial；MODEL（resolveModel 无参 → 硬编码默认）与默认 MODEL_ROTATION
  // 四个候选全部不在列表。preflightUpstream 第一跳已拿到 servedModels，第二跳却仍用
  // MODEL 发 chat 探针 → 404 → ok:false → 整轮停机。ledger 累计 206 条 aborted/infra/
  // UPSTREAM_UNREACHABLE，自主提议链（propose → author-task → auto-adopt）从未启动。
  // 「主模型刚被 chat 探针实证可用」是 filterServableRotation 的前提，而前提从未成立。
  const SERVED = ['group/group', 'zcode/GLM-5.4-Trial'];
  const PRIMARY = 'nvidia/nemotron-3-ultra-550b-a55b';

  it('主模型在列表里 → 原样用主模型（不改变任何既有行为）', () => {
    const r = pickProbeModel('deepseek-ai/deepseek-v4.1-flash', ['deepseek-ai/deepseek-v4.1-flash', 'group/group'], ['group/group', 'kimi']);
    expect(r).toEqual({ model: 'deepseek-ai/deepseek-v4.1-flash', switched: false, served: 2 });
  });

  it('主模型不在列表、候选里有在列表的 → 换成候选里第一个在列表的', () => {
    const r = pickProbeModel(PRIMARY, SERVED, ['nvidia/nemotron-3-super-120b-a12b', 'group/group', 'zcode/GLM-5.4-Trial']);
    expect(r.model).toBe('group/group');
    expect(r.switched).toBe(true);
  });

  it('主模型不在列表、候选里也没有 → 仍用主模型，让 404 原样暴露（不拿 served[0] 掩盖配置错）', () => {
    const r = pickProbeModel(PRIMARY, SERVED, ['nvidia/nemotron-3-super-120b-a12b', 'moonshotai/kimi-k2.6']);
    expect(r).toEqual({ model: PRIMARY, switched: false, served: 2 });
  });

  it('拿不到列表（无 /models 接口）→ 原样用主模型（无列表 ≠ 模型不存在）', () => {
    expect(pickProbeModel(PRIMARY, undefined, ['group/group'])).toEqual({ model: PRIMARY, switched: false, served: 0 });
    expect(pickProbeModel(PRIMARY, [], ['group/group']).model).toBe(PRIMARY);
    expect(pickProbeModel(PRIMARY, null, ['group/group']).model).toBe(PRIMARY);
  });

  it('空候选表 / 空主模型不炸', () => {
    expect(pickProbeModel(PRIMARY, SERVED, []).model).toBe(PRIMARY);
    expect(pickProbeModel('', SERVED, ['group/group']).model).toBe('');
  });

  it('候选里有非字符串 / 空串 → 跳过不炸', () => {
    const r = pickProbeModel(PRIMARY, SERVED, [null, '', 42, 'group/group']);
    expect(r.model).toBe('group/group');
  });

  it('接线：self-upgrade-loop 的 preflightUpstream 必须用 pickProbeModel 选探针模型（防回退成硬编码 MODEL）', async () => {
    const src = await import('node:fs/promises').then((m) =>
      m.readFile(new URL('../../scripts/self-upgrade-loop.ts', import.meta.url), 'utf8'),
    );
    expect(src).toMatch(/pickProbeModel\(/);
    // chat 探针的 body 必须用选出来的名字，不能再用裸 MODEL。
    const probeBody = /model:\s*([A-Za-z_][\w.]*),\s*messages:\s*\[\{\s*role:\s*'user',\s*content:\s*'ping'/.exec(src);
    expect(probeBody?.[1]).toBeDefined();
    expect(probeBody?.[1]).not.toBe('MODEL');
  });
});
