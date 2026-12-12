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
function deepClone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]),
  );
}

/** 解析 RFC 6901 指针；非法 `~` 转义抛「非法路径转义」。 */
function parsePointer(path) {
  if (path === '') return [];
  if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('非法路径转义');
  return path
    .split('/')
    .slice(1)
    .map((segment) => {
      let decoded = '';
      for (let index = 0; index < segment.length; index += 1) {
        const ch = segment[index];
        if (ch !== '~') {
          decoded += ch;
          continue;
        }
        const next = segment[index + 1];
        if (next === '0') {
          decoded += '~';
          index += 1;
        } else if (next === '1') {
          decoded += '/';
          index += 1;
        } else {
          throw new Error('非法路径转义');
        }
      }
      return decoded;
    });
}

function isContainer(value) {
  return value !== null && typeof value === 'object';
}

function navigate(doc, tokens) {
  let current = doc;
  for (const token of tokens) {
    if (!isContainer(current)) throw new Error('路径不存在');
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(token)) throw new Error('路径不存在');
      const index = Number(token);
      if (index >= current.length) throw new Error('路径不存在');
      current = current[index];
    } else {
      if (!Object.prototype.hasOwnProperty.call(current, token)) throw new Error('路径不存在');
      current = current[token];
    }
  }
  return current;
}

function parentOf(doc, tokens) {
  return navigate(doc, tokens.slice(0, -1));
}

function valueAt(doc, tokens) {
  if (tokens.length === 0) return doc;
  const parent = parentOf(doc, tokens);
  const key = tokens[tokens.length - 1];
  if (Array.isArray(parent)) {
    if (!/^\d+$/.test(key)) throw new Error('路径不存在');
    const index = Number(key);
    if (index >= parent.length) throw new Error('路径不存在');
    return parent[index];
  }
  if (!isContainer(parent) || !Object.prototype.hasOwnProperty.call(parent, key)) {
    throw new Error('路径不存在');
  }
  return parent[key];
}

function applyPatch(doc, ops) {
  let out = deepClone(doc);
  for (const op of Array.isArray(ops) ? ops : []) {
    if (!op || typeof op !== 'object') throw new Error('不支持的操作');
    const tokens = parsePointer(op.path);
    const root = tokens.length === 0;

    switch (op.op) {
      case 'add': {
        if (root) {
          out = deepClone(op.value);
          break;
        }
        const parent = parentOf(out, tokens);
        const key = tokens[tokens.length - 1];
        if (Array.isArray(parent)) {
          if (key === '-') {
            parent.push(deepClone(op.value));
            break;
          }
          if (!/^\d+$/.test(key)) throw new Error('数组下标越界');
          const index = Number(key);
          if (index > parent.length) throw new Error('数组下标越界');
          parent.splice(index, 0, deepClone(op.value));
        } else if (isContainer(parent)) {
          parent[key] = deepClone(op.value);
        } else {
          throw new Error('路径不存在');
        }
        break;
      }
      case 'remove': {
        if (root) throw new Error('路径不存在');
        const parent = parentOf(out, tokens);
        const key = tokens[tokens.length - 1];
        if (Array.isArray(parent)) {
          if (!/^\d+$/.test(key)) throw new Error('路径不存在');
          const index = Number(key);
          if (index >= parent.length) throw new Error('路径不存在');
          parent.splice(index, 1);
        } else if (isContainer(parent)) {
          if (!Object.prototype.hasOwnProperty.call(parent, key)) throw new Error('路径不存在');
          delete parent[key];
        } else {
          throw new Error('路径不存在');
        }
        break;
      }
      case 'replace': {
        if (root) {
          out = deepClone(op.value);
          break;
        }
        const parent = parentOf(out, tokens);
        const key = tokens[tokens.length - 1];
        if (Array.isArray(parent)) {
          if (!/^\d+$/.test(key)) throw new Error('路径不存在');
          const index = Number(key);
          if (index >= parent.length) throw new Error('路径不存在');
          parent[index] = deepClone(op.value);
        } else if (isContainer(parent)) {
          if (!Object.prototype.hasOwnProperty.call(parent, key)) throw new Error('路径不存在');
          parent[key] = deepClone(op.value);
        } else {
          throw new Error('路径不存在');
        }
        break;
      }
      case 'test': {
        if (!deepEqual(valueAt(out, tokens), op.value)) throw new Error('test 校验失败');
        break;
      }
      default:
        throw new Error('不支持的操作');
    }
  }
  return out;
}
module.exports = { applyPatch };
