import { configDefaults, defineConfig } from 'vitest/config';

/**
 * 测试并发配置。
 *
 * 为什么需要它：本仓库的用例里有**真实进程 spawn**（`sys.exec` 要起子进程，
 * 超时后还要等进程组被杀干净——本机 `taskkill` 到 close 约 11 秒）。默认的
 * 「按 CPU 核数无限制开 worker」在 64 个测试文件下会把 CPU 占满，
 * 于是纯计算用例（`expression-parser` 正常只需几毫秒）也会被饿到 5s 超时，
 * 表现为「一堆与改动无关的测试失败」。
 *
 * 这不是把测试改松，而是把并发降到机器真能承载的水平：
 * 每个 worker 拿得到 CPU，超时就只在真的卡住时发生。
 *
 * CI 优化策略：
 * - 单元测试：`test:unit` 用 forks pool + singleFork，快速并行
 * - 集成测试：`test:integration` 单独跑慢速测试，更长超时
 * - CI 组合：`test:ci` 串行跑 unit + integration，总计 < 5min
 */
export default defineConfig({
  test: {
    // 判据必须跑在确定环境里。派单循环 loadEnvFile(server/.env) 后把整个 env
    // 传给围栏子进程，一批断言「默认关闭」的用例于是只在派单里红、人工直跑全绿，
    // 围栏据此反复判「可复现真回归」。setupFiles 在每个 worker 加载测试模块之前
    // 执行 —— config 是模块级单例，放到 beforeEach 里改 env 已经太晚。
    setupFiles: ['tests/setup-hermetic-env.ts'],
    // tsc 会把 src 下的 *.test.ts 一并编译进 dist/；不排除的话 vitest 会把
    // 同一批用例按 src 和 dist 各跑一遍（文件数虚增、耗时翻倍，且 dist 还是
    // 旧构建时会给出误导性结论）。在默认排除项之上显式追加 dist。
    exclude: [
      ...configDefaults.exclude,
      '**/dist/**',
      // 沙箱镜像副本：Agent 的 fs 工具 jail 在 workspace/ 下，跑脚本需要一份
      // 完整 server 代码镜像（含 tests/）。它不是主仓库的测试源，重复扫描会让
      // 同一批用例跑两遍且副本环境不对（DB/env 路径不同）→ 假失败。
      'workspace/**',
      // 未采纳的判据草案：它们针对尚未实现的缺口，跑进全量回归必然红。
      // 命名上已经用 .candidate.ts 避开 include，这里再兜一层（有人改了后缀也不至于污染回归）。
      'candidates/**',
      // 运行态快照副本：checkpoint 会把受保护文件整棵复制到 data/checkpoints/，
      // 副本里的 *.test.ts 被扫进来会以「找不到 ./xxx.js」成批假失败（实测一次 5 个文件）。
      'data/**',
    ],
    // 使用 forks pool 避免线程池竞争，singleFork 确保进程隔离
    // maxWorkers 由 CLI 覆盖：unit=4, integration=1
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    // 默认 maxWorkers，可被 CLI --maxWorkers 覆盖
    maxWorkers: 2,
    // 含 spawn 的用例（sys-exec 的超时/进程组场景）单条就要 15s+，
    // 文件级已各自声明 timeout；这里只把默认值抬到不至于误杀集成测试的水平。
    testTimeout: 60_000,
    // hookTimeout 必须大于「worker 启动 + 排队」的耗时：
    // 高负载下 worker 启动实测可达 30s+，20s 的默认值必然误杀。
    hookTimeout: 90_000,
    // CI 环境下的额外配置
    ...(process.env.CI
      ? {
          // CI 下强制单进程串行，避免资源争抢
          maxWorkers: 1,
          // CI 超时更宽松
          testTimeout: 120_000,
          hookTimeout: 180_000,
        }
      : {
          // 本地开发可用更多并发
          maxWorkers: 2,
        }),
  },
});
