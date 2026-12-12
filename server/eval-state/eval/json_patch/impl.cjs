/**
 * json_patch：把一组 JSON Patch 操作（RFC 6902 子集）应用到文档上，返回新文档。
 * 路径是 RFC 6901 JSON Pointer。规范：
 *
 *   1) 指针以 '/' 开头，逐段解码：`~1` 还原成 '/'，`~0` 还原成 '~'；
 *      `~` 后面不是 0 或 1 属于非法转义 → 抛 Error('非法路径转义')。
 *      空字符串指针 '' 指向整个文档。
 *   2) 中间路径必须已存在：走到不存在的键/下标 → 抛 Error('路径不存在')。
 *   3) add：
 *      - 父容器是对象 → 直接设置该键（可新增）；
 *      - 父容器是数组 → 在该下标**之前**插入（后面的元素后移）；
 *        路径末段是 '-' 表示追加到末尾；下标超过数组长度 → 抛 Error('数组下标越界')。
 *   4) remove：目标必须存在，否则抛 Error('路径不存在')；数组元素删掉后其余前移。
 *   5) replace：目标必须**已存在**，否则抛 Error('路径不存在')。
 *   6) test：文档当前值与 value 深比较，不一致抛 Error('test 校验失败')。
 *   7) 其它 op → 抛 Error('不支持的操作')。
 *   8) 依次执行全部操作，输入文档不能被就地修改（返回的是新文档）。
 *
 * 当前实现是「按 '/' 直接拆分、不处理转义、不做存在性校验」的天真版本 ——
 * 这是真实缺陷，不是注释错误。
 * 文件是 CommonJS：必须保持 `module.exports = { ... }`，不要改成 ESM。
 */
function decodePointerSegment(segment) {
  // RFC 6901: ~1 -> /, ~0 -> ~
  // Illegal escape: ~ followed by anything other than 0 or 1
  let result = '';
  for (let i = 0; i < segment.length; i++) {
    if (segment[i] === '~') {
      if (i + 1 >= segment.length) {
        throw new Error('非法路径转义');
      }
      const next = segment[i + 1];
      if (next === '1') {
        result += '/';
        i++;
      } else if (next === '0') {
        result += '~';
        i++;
      } else {
        throw new Error('非法路径转义');
      }
    } else {
      result += segment[i];
    }
  }
  return result;
}

function parsePointer(pointer) {
  if (pointer === '') {
    return [];
  }
  if (!pointer.startsWith('/')) {
    throw new Error('路径不存在');
  }
  const segments = pointer.split('/').slice(1);
  return segments.map(decodePointerSegment);
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!keysB.includes(key)) return false;
    if (!deepEqual(a[key], b[key])) return false;
  }
  return true;
}

function applyPatch(doc, ops) {
  let out = JSON.parse(JSON.stringify(doc));
  for (const op of Array.isArray(ops) ? ops : []) {
    const tokens = parsePointer(op.path);
    // Empty pointer '' targets the whole document
    if (tokens.length === 0) {
      if (op.op === 'replace') {
        out = op.value;
      } else if (op.op === 'test') {
        if (!deepEqual(out, op.value)) {
          throw new Error('test 校验失败');
        }
      } else if (op.op === 'add') {
        // RFC 6902: add at root replaces the document
        out = op.value;
      } else if (op.op === 'remove') {
        throw new Error('路径不存在');
      } else {
        throw new Error('不支持的操作');
      }
      continue;
    }
    const last = tokens.pop();
    let parent = out;
    // Traverse to parent, validating existence of intermediate paths
    for (const token of tokens) {
      if (parent === null || parent === undefined) {
        throw new Error('路径不存在');
      }
      if (Array.isArray(parent)) {
        const idx = Number(token);
        if (!Number.isInteger(idx) || idx < 0 || idx >= parent.length) {
          throw new Error('路径不存在');
        }
        parent = parent[idx];
      } else {
        if (!(token in parent)) {
          throw new Error('路径不存在');
        }
        parent = parent[token];
      }
    }
    if (op.op === 'add') {
      if (Array.isArray(parent)) {
        if (last === '-') {
          parent.push(op.value);
        } else {
          const idx = Number(last);
          if (!Number.isInteger(idx) || idx < 0 || idx > parent.length) {
            throw new Error('数组下标越界');
          }
          parent.splice(idx, 0, op.value);
        }
      } else {
        parent[last] = op.value;
      }
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) {
        const idx = Number(last);
        if (!Number.isInteger(idx) || idx < 0 || idx >= parent.length) {
          throw new Error('路径不存在');
        }
        parent.splice(idx, 1);
      } else {
        if (!(last in parent)) {
          throw new Error('路径不存在');
        }
        delete parent[last];
      }
    } else if (op.op === 'replace') {
      if (Array.isArray(parent)) {
        const idx = Number(last);
        if (!Number.isInteger(idx) || idx < 0 || idx >= parent.length) {
          throw new Error('路径不存在');
        }
        parent[idx] = op.value;
      } else {
        if (!(last in parent)) {
          throw new Error('路径不存在');
        }
        parent[last] = op.value;
      }
    } else if (op.op === 'test') {
      let target;
      if (Array.isArray(parent)) {
        const idx = Number(last);
        if (!Number.isInteger(idx) || idx < 0 || idx >= parent.length) {
          throw new Error('路径不存在');
        }
        target = parent[idx];
      } else {
        if (!(last in parent)) {
          throw new Error('路径不存在');
        }
        target = parent[last];
      }
      if (!deepEqual(target, op.value)) {
        throw new Error('test 校验失败');
      }
    } else {
      throw new Error('不支持的操作');
    }
  }
  return out;
}
module.exports = { applyPatch };