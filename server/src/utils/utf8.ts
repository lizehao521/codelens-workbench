/**
 * UTF-8 字节边界安全裁剪（fs.read / sys.exec 共用）。
 *
 * 为什么单独成模块：两处都会「按字节上限截断 → toString('utf8')」。直接解码
 * 被切在字符中间的 Buffer，会在接缝处留下 U+FFFD（中文/emoji 最明显），
 * 而截断提示又让人以为「原文就是这样」——这类缺陷在英文夹具里永远测不出来。
 * 共享一个不变式比每个工具各写一遍更可靠：**解码的输入两端必须落在字符边界**。
 */

/**
 * 去掉尾部被切断的半个字符（最多丢 3 字节）。
 * 尾部若以 0x80-0xBF（续字节）结束，说明首字节在上限之外，整段丢弃。
 */
export function utf8TrimIncompleteTail(buf: Buffer): Buffer {
  let back = 0;
  while (back < 3 && buf.length - back > 0 && (buf[buf.length - back - 1]! & 0xc0) === 0x80) back += 1;
  const leadIndex = buf.length - back - 1;
  if (leadIndex < 0) return buf;
  const lead = buf[leadIndex]!;
  const need = lead < 0x80 ? 1 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
  return need > back + 1 ? buf.subarray(0, leadIndex) : buf;
}

/**
 * 去掉头部被切断的半个字符（最多丢 3 字节）。
 * 头部若以 0x80-0xBF 开头，说明这一段是从某个字符中间切下来的，续字节本身无意义。
 */
export function utf8TrimIncompleteHead(buf: Buffer): Buffer {
  let i = 0;
  while (i < 3 && i < buf.length && (buf[i]! & 0xc0) === 0x80) i += 1;
  return i === 0 ? buf : buf.subarray(i);
}