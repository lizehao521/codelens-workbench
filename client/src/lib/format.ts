// 展示层格式化：相对时间 / token 数 / 代码行数

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前 / 具体日期 */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  // 边界：NaN / ±Infinity 时间戳（上游 Number() 转换失败即产出 NaN）不得渲染成 NaN/NaN/NaN。
  // 与 formatTokens 的 Number.isFinite 守卫保持同一纪律（NEW22 L-04）。
  if (!Number.isFinite(timestamp)) return '—';
  const diff = Math.max(0, now - timestamp);
  if (diff < MINUTE) return '刚刚';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} 分钟前`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时前`;
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)} 天前`;
  const d = new Date(timestamp);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/** token 数格式化：999 / 1.2k */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n < 1000) return String(Math.floor(n));
  return `${(n / 1000).toFixed(1)}k`;
}

/** 代码行数（空串为 0 行） */
export function countCodeLines(code: string): number {
  if (!code) return 0;
  return code.split('\n').length;
}

/** 生成短 id（优先 crypto.randomUUID，缺失时才退回 Math.random；同一毫秒内不撞 key） */
export function createId(prefix = 'id'): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

/** 复制文本到剪贴板（Clipboard API + 降级方案），返回是否成功 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // Clipboard API 不可用/被拒（权限策略/非安全上下文）→ 降级到 execCommand；留痕不静默。
    console.warn('[format] Clipboard API 写入失败，降级到 execCommand:', err instanceof Error ? err.message : err);
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand('copy');
    } finally {
      // 边界：execCommand 在权限策略下会抛 NotAllowedError。旧实现把 removeChild 放在
      // 它之后，抛错即跳过 → 每次失败都在 body 里泄漏一个 fixed/opacity:0 的 textarea，
      // 且它持有 select() 后的选区会抢焦点。见 RSI 审查 NEW22 L-03。
      textarea.remove();
    }
  } catch {
    return false;
  }
}
