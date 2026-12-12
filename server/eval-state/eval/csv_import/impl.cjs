/**
 * csv_import：把 CSV 原始文本解析成二维表。规范：
 *
 *   1) 开头的 BOM（\uFEFF）要剥掉。
 *   2) 换行支持 \n、\r\n 与单独的 \r；统一按 \n 处理（引号内也一样）。
 *   3) 字段用逗号分隔。字段可以用双引号包裹：
 *      - 引号内允许逗号、换行；
 *      - 连续两个双引号 "" 表示一个字面量双引号。
 *   4) 引号必须出现在字段的第一个字符；闭合引号后只能紧跟逗号、换行或文件结束。
 *   5) 未引用字段两端的空格 / 制表符要 trim；引用字段的内容原样保留。
 *   6) 空行（含纯空白行）跳过，不算行、也不算错误。
 *   7) 列数不一致的行不算行，记一条错误：
 *      { line, message: '列数不一致（期望 N，实际 M）' }；
 *      期望列数取第一条成功解析的记录的列数。
 *   8) 引号未闭合：记 { line, message: '引号未闭合' } 并结束解析；
 *      闭合引号后出现其它字符：记 { line, message: '引号闭合后出现多余字符' }，
 *      该行跳过、后续行继续。
 *   9) line 是记录起始的物理行号（从 1 开始），要计入引号内的换行。
 *
 * 返回 { rows: string[][], errors: [{ line, message }] }。
 *
 * 当前实现是「按行拆分 + 按逗号拆分」的天真版本 —— 这是真实缺陷，不是注释错误。
 * 文件是 CommonJS：必须保持 `module.exports = { ... }`，不要改成 ESM。
 */
function parseCsv(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const rows = [];
  const errors = [];
  let expected = undefined;

  // Normalize line endings: \r\n -> \n, standalone \r -> \n
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  let pos = 0;
  const len = normalized.length;
  let physicalLine = 1;
  let recordStartLine = 1;

  function advance(n) {
    for (let i = 0; i < n; i++) {
      if (pos < len && normalized[pos] === '\n') {
        physicalLine++;
      }
      pos++;
    }
  }

  function parseField() {
    // Check if field starts with quote (MUST be first character, no leading whitespace)
    if (pos < len && normalized[pos] === '"') {
      // Quoted field
      pos++; // skip opening quote
      let value = '';

      while (pos < len) {
        const ch = normalized[pos];

        if (ch === '"') {
          // Check for escaped quote ""
          if (pos + 1 < len && normalized[pos + 1] === '"') {
            value += '"';
            pos += 2;
          } else {
            // Closing quote
            pos++; // skip closing quote
            // After closing quote, next char MUST be comma, newline, or EOF (no whitespace allowed)
            if (pos < len) {
              const nextCh = normalized[pos];
              if (nextCh !== ',' && nextCh !== '\n') {
                // Extra characters after closing quote (including whitespace)
                return { value: null, quoted: true, error: '引号闭合后出现多余字符', line: recordStartLine };
              }
            }
            return { value, quoted: true };
          }
        } else if (ch === '\n') {
          // Newline inside quoted field
          value += '\n';
          advance(1);
        } else {
          value += ch;
          advance(1);
        }
      }

      // Unclosed quote
      return { value: null, quoted: true, error: '引号未闭合', line: recordStartLine };
    } else {
      // Unquoted field - collect raw then trim
      let value = '';
      while (pos < len) {
        const ch = normalized[pos];
        if (ch === ',' || ch === '\n') {
          break;
        }
        value += ch;
        advance(1);
      }
      // Trim unquoted field
      return { value: value.trim(), quoted: false };
    }
  }

  while (pos < len) {
    // Skip empty lines (whitespace only)
    const lineStart = pos;
    let hasNonWhitespace = false;
    let tempPos = pos;
    while (tempPos < len && normalized[tempPos] !== '\n') {
      if (normalized[tempPos] !== ' ' && normalized[tempPos] !== '\t') {
        hasNonWhitespace = true;
        break;
      }
      tempPos++;
    }

    if (!hasNonWhitespace) {
      // Skip this empty line
      while (pos < len && normalized[pos] !== '\n') {
        pos++;
      }
      if (pos < len && normalized[pos] === '\n') {
        physicalLine++;
        pos++;
      }
      continue;
    }

    recordStartLine = physicalLine;
    const fields = [];
    let fieldError = null;

    while (pos < len) {
      const result = parseField();

      if (result.error) {
        fieldError = result;
        break;
      }

      fields.push(result.value);

      if (pos >= len) {
        break;
      }

      const ch = normalized[pos];
      if (ch === ',') {
        pos++; // skip comma
        // Check if next is newline or EOF - this means trailing comma, add empty field
        if (pos >= len || normalized[pos] === '\n') {
          fields.push('');
          if (pos < len && normalized[pos] === '\n') {
            advance(1); // skip newline
          }
          break;
        }
        continue;
      } else if (ch === '\n') {
        advance(1); // skip newline
        break;
      } else {
        // Should not happen if parseField handles correctly
        break;
      }
    }

    if (fieldError) {
      errors.push({ line: fieldError.line, message: fieldError.error });
      if (fieldError.error === '引号未闭合') {
        // End parsing on unclosed quote
        break;
      }
      // For extra chars after quote, skip to next line
      while (pos < len && normalized[pos] !== '\n') {
        pos++;
      }
      if (pos < len && normalized[pos] === '\n') {
        advance(1);
      }
      continue;
    }

    // Check column count
    if (expected === undefined) {
      expected = fields.length;
    } else if (fields.length !== expected) {
      errors.push({
        line: recordStartLine,
        message: `列数不一致（期望 ${expected}，实际 ${fields.length}）`
      });
      continue;
    }

    rows.push(fields);
  }

  return { rows, errors };
}

module.exports = { parseCsv };