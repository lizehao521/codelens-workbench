/**
 * parseQuery：解析 URL 查询串。
 *
 * 规范：
 *   1) 允许以 "?" 开头，先剥掉；
 *   2) 以 "&" 分段，空段跳过；
 *   3) 只在第一个 "=" 处切分；没有 "=" 的段视为「键存在、值为空串」；
 *   4) 键和值都做 decodeURIComponent；解码失败时保留原样，不要抛错；
 *   5) "+" 视为空格；
 *   6) 同一键重复出现时，后出现的覆盖先出现的。
 *
 * 当前实现不剥 "?"、不解码、不处理 "+"、缺 "=" 时值为 undefined —— 都是真实缺陷。
 * 文件是 CommonJS：必须保持 `module.exports = { ... }`，不要改成 ESM。
 */
function parseQuery(input) {
  const out = {};
  let str = String(input);

  // 1) 剥离开头的 "?"
  if (str.startsWith('?')) {
    str = str.slice(1);
  }

  // 2) 以 "&" 分段，空段跳过
  for (const part of str.split('&')) {
    if (part === '') continue;

    // 3) 只在第一个 "=" 处切分
    const eqIndex = part.indexOf('=');
    let k, v;
    if (eqIndex === -1) {
      // 没有 "=" 的段视为「键存在、值为空串」
      k = part;
      v = '';
    } else {
      k = part.slice(0, eqIndex);
      v = part.slice(eqIndex + 1);
    }

    // 4) "+" 视为空格，然后 decodeURIComponent
    const decode = (s) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        // 解码失败时保留原样
        return s.replace(/\+/g, ' ');
      }
    };

    out[decode(k)] = decode(v);
  }

  return out;
}

module.exports = { parseQuery };