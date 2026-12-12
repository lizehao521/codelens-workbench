/**
 * Dual-track tool naming: canonical dotted names inside the platform, sanitized
 * underscore names on the wire. Single implementation shared by the normalizer,
 * the registry and the executor so sanitize/reverse can never drift apart.
 */

export const CANONICAL_NAME_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
/**
 * Wire-name shape: sanitizeToolName 的输出形态（单段，边界已修剪）。
 *
 * 必须包含 `-`：sanitizeToolName 的折叠集合 `[^a-zA-Z0-9_-]` 保留连字符，
 * 而 MCP 外部服务器的工具名普遍带连字符（`my-server_search`）。此前这里的字符集
 * 不含 `-`，于是 sanitize 的输出被自己家族的校验判为非法——「sanitize 的输出
 * 必须能回喂校验」这条不变式在含连字符的输入上不成立。两处集合现在一致。
 */
export const WIRE_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
const MAX_WIRE_LENGTH = 64;

/**
 * Rejects malformed canonical names at registration time, not at request time.
 * 双轨约定不变：点号规范名或它的下划线线名形态都算合法（sanitize 的输出必须能回喂校验）。
 */
export function assertCanonicalName(name: string): void {
  if (!CANONICAL_NAME_RE.test(name) && !isWellFormedWireName(name)) {
    throw new Error(
      `invalid canonical tool name "${name}": must match ${CANONICAL_NAME_RE.source} or be a sanitized wire name (${WIRE_NAME_RE.source}, no "__", no edge "_" / "-")`,
    );
  }
}

/** 线名不变量：单段、无连续下划线、边界不残留分隔符、不超上限。 */
function isWellFormedWireName(name: string): boolean {
  return (
    WIRE_NAME_RE.test(name) &&
    name.length <= MAX_WIRE_LENGTH &&
    !name.includes('__') &&
    !/^[_-]/.test(name) &&
    !/[_-]$/.test(name)
  );
}

/**
 * Canonical -> wire. Dots and every character outside `[a-zA-Z0-9_-]` collapse to `_`,
 * runs collapse, edges are trimmed, non-leading-letter results get a `t_` prefix,
 * and the result is capped at 64 characters.
 */
export function sanitizeToolName(canonical: string): string {
  const collapsed = canonical
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  const prefixed = /^[a-zA-Z]/.test(collapsed) ? collapsed : `t_${collapsed}`;
  // 截断点可能正好落在分隔符上，因此边界修剪必须在 cap 之后再补一次：
  // 否则线名以 `_`（或 `-`）收尾，uniquifyWireNames 再拼 `_N` 后缀就会出现 `__`，
  // 与「下划线连续折叠」的约定自相矛盾。
  return trimWireEdges(prefixed.slice(0, MAX_WIRE_LENGTH));
}

/**
 * 修剪线名两端的分隔符（`_` 与 `-`），并保证结果非空。
 *
 * 为什么连 `-` 一起修：线名的对外契约是「末字符是字母或数字」。只修 `_` 时，
 * `sanitizeToolName('a.b-')` 会留下 `a_b-` —— 它过了 WIRE_NAME_RE，却违反了这条契约，
 * 且 `uniquifyWireNames` 再拼后缀会得到 `a_b-_2`（连字符紧邻下划线，读起来是两段分隔）。
 * 极端全分隔符输入回退为 `t`，保证返回值永远是非空、首字符为字母的线名。
 */
function trimWireEdges(name: string): string {
  const trimmed = name.replace(/^[_-]+/, '').replace(/[_-]+$/, '');
  return trimmed.length > 0 ? trimmed : 't';
}

/**
 * Wire -> lookup key. Providers vary on case and stray whitespace; normalize before
 * hitting the reverse index so `HTTP_Request` and `http_request` resolve identically.
 */
export function normalizeWireName(wire: string): string {
  return wire.trim().toLowerCase();
}

export function buildReverseIndex(defs: readonly { name: string; wireName: string }[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const def of defs) {
    // 双轨注册：canonical 点号名（平台内部用）+ wire 下划线名（外部 provider 用）
    // 模型可能发 `fs.list`（canonical）也可能发 `fs_list`（wire），两条都要能 resolve。
    for (const rawKey of [def.name, def.wireName]) {
      const key = normalizeWireName(rawKey);
      // First registration wins: later conflicts were already suffixed at registration.
      if (!index.has(key)) index.set(key, def.name);
    }
  }
  return index;
}

/** Resolves a wire name back to the canonical name, or null when unknown. */
export function resolveCanonical(index: ReadonlyMap<string, string>, wire: string): string | null {
  return index.get(normalizeWireName(wire)) ?? null;
}

/**
 * De-duplicates wire names across a registration batch by appending `_2`, `_3`, ...
 * Keeps the canonical names untouched.
 */
export function uniquifyWireNames(canonicals: readonly string[]): Map<string, string> {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  const occurrences = new Map<string, number>();
  for (const canonical of canonicals) {
    const base = sanitizeToolName(canonical);
    let candidate = base;
    let suffix = 2;
    while (taken.has(candidate)) {
      const suffixText = String(suffix);
      // 截断 base 时同样会落在分隔符上，必须再修剪一次边界，否则拼出 `__N`。
      const stem = trimWireEdges(base.slice(0, MAX_WIRE_LENGTH - suffixText.length - 1));
      candidate = `${stem}_${suffixText}`;
      suffix += 1;
    }
    taken.add(candidate);
    // 同一 canonical 在批量里重复出现时，Map 的 key 不能互相覆盖（否则丢条目）；
    // 后续出现用 `#n` 区分 key。`get(canonical)` 仍返回首个线名。
    const seen = (occurrences.get(canonical) ?? 0) + 1;
    occurrences.set(canonical, seen);
    result.set(seen === 1 ? canonical : `${canonical}#${seen}`, candidate);
  }
  return result;
}
/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：钉死「线名末字符必须是字母或数字」「sanitize 的输出必须能回喂
 *           assertCanonicalName」这两条不变式，防止后续再出现 `__N` / 尾随 `-_`。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/self-upgrade/tool-name-truncate-trailing-underscore.test.ts
 * 预期结果：5 条用例全绿。含连字符输入（如 `my-server.search`）返回
 *           `my-server_search`，且 WIRE_NAME_RE / isWellFormedWireName 判为合法。
 * 说明：tests/ 属人所有（D4），本文件只补注释，不改测试。
 */