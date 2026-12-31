// 浏览器端文本文件下载：Blob + object URL + 临时 <a download> 触发保存。
// sanitizeFilename 清洗用户可控标题，避免路径分隔符 / 非法字符 / 控制字符进入下载文件名。

/** 清洗文件名主干：去除控制字符，替换非法字符与空白为 `_`，去首尾下划线/点，空则回退，按码点截断 60 字符。 */
export function sanitizeFilename(raw: string, fallback = 'session'): string {
  const cleaned = Array.from(raw)
    .filter((ch) => (ch.codePointAt(0) ?? 0) > 0x1f && (ch.codePointAt(0) ?? 0) !== 0x7f)
    .join('')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^[_.]+|[_.]+$/g, '');
  // Array.from 按码点切分，截断时不会切断代理对（emoji 等）
  const truncated = Array.from(cleaned).slice(0, 60).join('').replace(/[_.]+$/g, '');
  return truncated.length > 0 ? truncated : fallback;
}

/** 触发浏览器下载一段文本；mime 缺省按 Markdown（UTF-8）。非浏览器环境（无 document）静默跳过。 */
export function downloadTextFile(
  filename: string,
  text: string,
  mime = 'text/markdown;charset=utf-8',
): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // 延迟回收：同步 revoke 在部分浏览器会让刚触发的下载拿不到 blob
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
