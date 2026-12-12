/**
 * 单行解析。规范见入口 impl.cjs 头部注释。
 *
 * 当前实现只做了「按逗号切开 + Number()」，没有 trim，也没有校验 qty / 价格 /
 * 折扣的合法区间 —— 这些缺陷会让非法行混进台账。
 */
function parseRow(line) {
  const parts = String(line).split(',');
  if (parts.length < 3 || parts.length > 4) return null;
  const sku = parts[0].trim();
  const qty = Number(parts[1].trim());
  const unitPrice = Number(parts[2].trim());
  const hasDiscount = parts.length > 3;
  const discountRaw = hasDiscount ? parts[3].trim() : '';
  const discount = hasDiscount ? Number(discountRaw) : 0;
  if (sku.length === 0) return null;
  if (!Number.isInteger(qty) || qty < 1) return null;
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return null;
  if (hasDiscount && (discountRaw === '' || !Number.isFinite(discount) || discount < 0 || discount > 1)) {
    return null;
  }
  return { sku, qty, unitPrice, discount };
}

function isBlank(line) {
  return String(line).trim() === '';
}

module.exports = { parseRow, isBlank };
