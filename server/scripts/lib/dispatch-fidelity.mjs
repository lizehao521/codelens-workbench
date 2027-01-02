/**
 * 派单通道保真：两件「缺证据不等于反证」的事。
 *
 * 1. readToolCallEvidence —— stdout 里没有 run_report 时，toolCallCount 是**未知**，
 *    不是 0。旧写法 `?? 0` 让循环对着一次上游 404 打印「你只说不做」，
 *    把根本没被派出去的一轮说成模型的行为问题。
 * 2. filterServableRotation —— 换模型的候选必须是上游真实服务的 ID。
 *    主模型永远保留 —— 但自 R137-C1 起它的「可用」不再由探针实证：预检探针经 pickProbeModel
 *    可能换用候选，主模型本身仍可能不在 /models 列表（此时派单会在上游 404，由归因层接住）。
 *    这里保留 primary 只是不替配置方改 MODEL；后备候选按列表过滤，拿不到列表一律放行
 *    （无列表接口 ≠ 模型不存在）。
 */

/** 从派单 stdout 里取最后一次 toolCallCount；缺席时 known=false。 */
export function readToolCallEvidence(output) {
  const hits = [...String(output ?? '').matchAll(/"toolCallCount":(\d+)/g)];
  if (hits.length === 0) return { known: false, count: null };
  return { known: true, count: Number(hits[hits.length - 1][1]) };
}

/**
 * 规格化 MODEL_ROTATION：主模型（resolveModel 的结果）恒为首位。
 * 调度器 DEFAULT_CONFIG.modelRotation 的旧模型表经 RSI_MODEL_ROTATION 透传后会盖过
 * env 选出的主模型，使 propose-gaps 的 RSI_MODEL=MODEL_ROTATION[0] 指向上游不服务的
 * ID（R151 BLK-C1）。这里只置顶与去重，保留其余候选顺序。
 */
export function ensurePrimaryFirst(primary, rotation) {
  const main = typeof primary === 'string' ? primary.trim() : '';
  const candidates = (Array.isArray(rotation) ? rotation : [])
    .filter((m) => typeof m === 'string' && m.trim() !== '')
    .map((m) => m.trim());
  const seen = new Set(main ? [main] : []);
  const rest = candidates.filter((m) => {
    if (seen.has(m)) return false;
    seen.add(m);
    return true;
  });
  return main ? [main, ...rest] : rest;
}

/** 按上游实际服务的模型列表过滤换模型候选。 */
export function filterServableRotation(rotation, served) {
  const [primary, ...rest] = rotation ?? [];
  if (primary === undefined) return { kept: [], dropped: [], verified: false };
  const list = Array.isArray(served) ? served.filter(Boolean) : [];
  if (list.length === 0) return { kept: [...rotation], dropped: [], verified: false };
  const set = new Set(list);
  const kept = [primary];
  const dropped = [];
  for (const m of rest) (set.has(m) ? kept : dropped).push(m);
  return { kept, dropped, verified: true };
}
/**
 * 选 chat 探针要用的模型（R137-C1，轮 137 · 自己 RSI 进化自己）。
 *
 * 为什么要有它：filterServableRotation 的头注释说「主模型刚被 chat 探针实证可用，
 * 永远保留」—— 但 preflightUpstream 第一跳已经拿到 /models 列表，第二跳却仍拿
 * 硬编码默认的 MODEL 去探。实测（2026-12-31 magpie）上游只服务 group/group，默认
 * MODEL 与四个候选全部不在列表，探针 404 → ok:false → 整轮停机，filterServableRotation
 * 永远执行不到。ledger 累计 206 条 aborted/UPSTREAM_UNREACHABLE，自主提议链从未启动。
 *
 * 口径（三条，缺一条都会把配置错洗白或把好端点误挡）：
 *  1. 列表里有主模型 → 原样用主模型，既有行为零变化。
 *  2. 列表里没有主模型、但候选里有在列表的 → 用候选里第一个在列表的。
 *     只从**候选**里挑，不拿 served[0]：候选表是配置声明的「我允许用这些」，
 *     served[0] 是上游碰巧有的，用后者探等于替配置方做决定。
 *  3. 两边都没有 / 拿不到列表 → 仍用主模型，让 404 原样暴露（无列表 ≠ 模型不存在）。
 *
 * @param primary  resolveModel() 的结果
 * @param served   /models 返回的 id 列表（可能 undefined / null / []）
 * @param rotation MODEL_ROTATION 候选表
 * @returns {{ model: string, switched: boolean, served: number }}
 *          switched=true 表示探针用的不是主模型，调用方必须把它写进 reason 留痕。
 */
export function pickProbeModel(primary, served, rotation) {
  const main = typeof primary === 'string' ? primary : '';
  const list = Array.isArray(served) ? served.filter((x) => typeof x === 'string' && x.length > 0) : [];
  const set = new Set(list);
  if (list.length === 0 || main === '' || set.has(main)) {
    return { model: main, switched: false, served: list.length };
  }
  const candidates = Array.isArray(rotation) ? rotation : [];
  for (const m of candidates) {
    if (typeof m === 'string' && m.length > 0 && set.has(m)) {
      return { model: m, switched: true, served: list.length };
    }
  }
  return { model: main, switched: false, served: list.length };
}
