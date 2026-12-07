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
  const qtyStr = parts[1].trim();
  const unitPriceStr = parts[2].trim();
  const discountStr = parts.length > 3 ? parts[3].trim() : '0';

  if (sku === '') return null;

  const qty = Number(qtyStr);
  const unitPrice = Number(unitPriceStr);
  const discount = Number(discountStr);

  if (!Number.isInteger(qty) || qty < 1) return null;
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return null;
  if (!Number.isFinite(discount) || discount < 0 || discount > 1) return null;

  return {
    sku,
    qty,
    unitPrice,
    discount,
  };
}

function isBlank(line) {
  return String(line).trim() === '';
}

module.exports = { parseRow, isBlank };