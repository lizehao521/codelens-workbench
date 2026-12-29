// 管理员令牌存储（方案 B）：用后即弃、不进 localStorage。
// 仅保存在当前标签页 sessionStorage（关闭标签页即失效）+ 模块内存兜底；
// storage 不可用或被禁用（隐私模式/配额/安全策略）时安全降级为纯内存，不抛异常。

export const ADMIN_TOKEN_HEADER = 'X-Codelens-Admin-Token';

const STORAGE_KEY = 'codelens.admin-token.v1';

let memoryToken = '';

function storageGet(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storageSet(token: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (token.length > 0) {
      sessionStorage.setItem(STORAGE_KEY, token);
    } else {
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // removeItem 失败时用空串覆盖，避免旧令牌残留在 storage 里被下次回填「复活」。
        sessionStorage.setItem(STORAGE_KEY, '');
      }
    }
  } catch {
    // 存储不可用时退化为仅内存，不影响本次标签页内使用。
  }
}

/** 读取令牌：优先内存；内存为空时回填 sessionStorage 中的值（覆盖模块重建/同页刷新）。 */
export function getAdminToken(): string {
  if (memoryToken.length > 0) return memoryToken;
  const stored = (storageGet() ?? '').trim();
  if (stored.length > 0) {
    memoryToken = stored;
    return stored;
  }
  return '';
}

/** 保存令牌（trim；空串等价清除）。 */
export function setAdminToken(token: string): void {
  const normalized = token.trim();
  memoryToken = normalized;
  storageSet(normalized);
}

/** 清除当前标签页内的管理员令牌。 */
export function clearAdminToken(): void {
  memoryToken = '';
  storageSet('');
}
