// 设备标识持久化 —— v2.0 服务端会话归属
// 会话本体在服务端 SQLite；本文件存「每会话的设备令牌映射」与「上次看到哪条」。
// 迁移：旧的单令牌键若存在，视为对既有会话的兜底令牌保留。

const SESSION_TOKENS_KEY = 'codelens.sessionTokens.v1';
const ACTIVE_SESSION_KEY = 'codelens.activeSession.v2';
const LEGACY_DEVICE_TOKEN_KEY = 'codelens.deviceToken.v2';

/**
 * 形状守卫：localStorage 里的值可能是**合法 JSON 但不是对象**（`"null"` / `"[]"` / `"\"x\""` / `"123"`）。
 * 旧实现直接 `return JSON.parse(raw)`，把 `any` 谎报成 `Record<string, string>`：
 * 调用方 `mapping[sessionId]` 在 null 上抛 TypeError，而该调用发生在
 * `serverSessionStore` 的 `create()` 初始化器里（不在任何 try 内）→ 整页白屏。
 * 见 RSI 审查 NEW22 S-01 / L-01。
 */
function isTokenMap(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === 'string');
}

function loadMapping(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SESSION_TOKENS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isTokenMap(parsed)) return parsed;
      // 形状不对：丢弃脏数据，落到下面的迁移/空表分支，绝不让非对象进入调用方。      localStorage.removeItem(SESSION_TOKENS_KEY);
    }
  } catch (err) {
    // 解析失败同样走迁移分支；只记错误摘要（绝不打印令牌值）。
    console.warn('[device-store] 读取设备令牌映射失败，改走迁移/空表兜底:', err instanceof Error ? err.message : err);
  }
  // 迁移：旧的单令牌若存在，作为兜底令牌保留（不指定 sessionId 时使用）
  try {
    const legacy = localStorage.getItem(LEGACY_DEVICE_TOKEN_KEY);
    if (legacy) {
      const mapping = { '_legacy': legacy };
      localStorage.setItem(SESSION_TOKENS_KEY, JSON.stringify(mapping));
      return mapping;
    }
  } catch (err) {
    console.warn('[device-store] legacy 令牌迁移失败（忽略）:', err instanceof Error ? err.message : err);
  }
  return {};
}

function saveMapping(mapping: Record<string, string>): void {
  try {
    localStorage.setItem(SESSION_TOKENS_KEY, JSON.stringify(mapping));
  } catch (err) {
    // 无痕模式/配额满：内存态仍可用，留痕不阻断。
    console.warn('[device-store] 写入设备令牌映射失败（内存态继续）:', err instanceof Error ? err.message : err);
  }
}

export function loadDeviceToken(sessionId?: string | null): string | null {
  const mapping = loadMapping();
  if (sessionId && mapping[sessionId]) return mapping[sessionId];
  // 兜底：无 sessionId 或该会话无专属令牌时，返回 legacy 令牌（若有）
  return mapping['_legacy'] ?? null;
}

export function saveDeviceToken(token: string, sessionId?: string | null): void {
  const mapping = loadMapping();
  if (sessionId) {
    mapping[sessionId] = token;
  } else {
    mapping['_legacy'] = token;
  }
  saveMapping(mapping);
}

/** BUG-4：删除会话时清除该会话的专属令牌映射，避免 localStorage 中令牌只增不减。
 * 只删每会话键；_legacy 兜底令牌（方案 B 多会话共享）保留，不影响其它会话。 */
export function deleteDeviceTokenForSession(id: string): void {
  const mapping = loadMapping();
  if (!(id in mapping)) return;
  delete mapping[id];
  saveMapping(mapping);
}

/** 本设备已知的全部设备令牌（_legacy + 每会话映射值），去重后返回。
 * BUG-8：服务端列表按单一令牌哈希过滤，方案 A 时期的「每会话独立令牌」
 * 使一次查询只剩 1 个会话；loadList 用这里返回的每个令牌各查一次再合并。 */
export function loadAllDeviceTokens(): string[] {
  const mapping = loadMapping();
  const seen = new Set<string>();
  for (const value of Object.values(mapping)) {
    if (typeof value === 'string' && value) seen.add(value);
  }
  return [...seen];
}

/** F-07：当前设备令牌（优先 active/_legacy，再兜底首个每会话映射，覆盖恢复流程）。 */
export function currentDeviceToken(): string | null {
  return loadDeviceToken() ?? loadAllDeviceTokens()[0] ?? null;
}

/** 清除本机全部设备令牌（每会话映射 + legacy 兜底）。 */
export function clearDeviceTokens(): void {
  try {
    localStorage.removeItem(SESSION_TOKENS_KEY);
    localStorage.removeItem(LEGACY_DEVICE_TOKEN_KEY);
  } catch (err) {
    console.warn('[device-store] 清除设备令牌失败（忽略）:', err instanceof Error ? err.message : err);
  }
}

export function loadActiveSessionId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveActiveSessionId(id: string | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_SESSION_KEY, id);
    else localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch (err) {
    console.warn('[device-store] 记录当前会话 id 失败（忽略）:', err instanceof Error ? err.message : err);
  }
}