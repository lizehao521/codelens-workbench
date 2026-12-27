// 轮 87 清理：删掉临时探测脚本（未跟踪文件，git rm 不适用）。
import { rmSync } from 'node:fs';

for (const f of ['server/tests/_r87_path_probe.mjs']) {
  try {
    rmSync(f);
    console.log('removed', f);
  } catch (e) {
    console.log('skip', f, String(e));
  }
}
