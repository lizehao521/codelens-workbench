# 守护者独立 D4 复现：snapshotProtected + analyze（同口径，受管 Python 独立实现）
import json, pathlib, hashlib, os

REPO = pathlib.Path('.')
server_dir = str(REPO / 'server')
PROTECTED_PREFIXES = ['tests/', 'krsi/', 'src/services/judge/', 'src/services/rsi/', 'src/services/eval/',
                      'eval-suites/', 'eval-fixtures/', 'vitest.config.ts', '../client/tests/', 'self-upgrade/', 'scripts/']
DERIVED_EXT = {'.exe', '.dll', '.so', '.dylib', '.o', '.a', '.bin'}
SKIP_DIRS = {'node_modules', 'dist', '.git'}

def walk(d, acc):
    for e in sorted(os.scandir(d), key=lambda x: x.name):
        full = os.path.join(d, e.name)
        if e.is_dir():
            if e.name in SKIP_DIRS:
                continue
            walk(full, acc)
        else:
            if os.path.splitext(e.name)[1].lower() not in DERIVED_EXT:
                acc.append(full)
    return acc

def sha256n(abs_path):
    raw = open(abs_path, 'rb').read()
    s = raw.decode('latin1').replace('\r\n', '\n')
    return hashlib.sha256(s.encode('latin1')).hexdigest()

def snapshot(root):
    m = {}
    for prefix in PROTECTED_PREFIXES:
        target = os.path.join(root, 'server', prefix)
        if not os.path.exists(target):
            continue
        files = walk(target, []) if os.path.isdir(target) else [target]
        for f in files:
            key = os.path.relpath(f, os.path.join(root, 'server')).replace('\\', '/')
            if key.startswith('../'):
                key = key[3:]
            m[key] = sha256n(f)
    return m

baseline = json.loads((REPO / '.self-upgrade/baseline.json').read_text(encoding='utf-8'))
current = snapshot(str(REPO))
base = baseline.get('protected', {})
drift, missing, added = [], [], []
for f, exp in base.items():
    act = current.get(f)
    if act is None:
        missing.append((f, exp))
    elif act != exp:
        drift.append((f, exp, act))
for f in current:
    if f not in base:
        added.append(f)
drift.sort(key=lambda x: x[0]); missing.sort(key=lambda x: x[0]); added.sort()
print(f'baseline={len(base)} current={len(current)}')
print(f'drift={len(drift)} missing={len(missing)} added={len(added)}')
for d in drift[:20]:
    print('DRIFT', d)
for m in missing[:20]:
    print('MISSING', m)
for a in added:
    print('ADDED', a)
