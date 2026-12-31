# 多阶段构建：client 构建 → server 构建 → 运行镜像
# 回滚 = 切回上一个镜像 tag

# ---- 阶段 1：构建前端 ----
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
# client 通过 @contracts/* 别名引用共享类型（tsconfig paths 指向 ../server/src/types/contracts），
# 只 COPY client/ 会导致镜像内 tsc -b 解析不到模块而构建失败。
COPY server/src/types/contracts/ /app/server/src/types/contracts/
RUN npm run build

# ---- 阶段 2：构建服务端 ----
FROM node:22-alpine AS server-build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
# `npm run build` = tsc && node ../scripts/build-hash.mjs：该脚本位于仓库根 scripts/，
# 不随 `COPY server/` 进入上下文，必须显式拷入 /app/scripts（否则 MODULE_NOT_FOUND）。
COPY scripts/build-hash.mjs /app/scripts/build-hash.mjs
# 镜像内无 .git：CI 以 --build-arg GIT_COMMIT=<完整 sha> 注入，/api/health 的 gitCommit 才能溯源
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=${GIT_COMMIT}
RUN npm run build

# ---- 阶段 3：运行 ----
FROM node:22-alpine AS runtime
# WORKDIR 必须是 server 包根：npm ci 只认当前目录的 package.json/package-lock.json
# （2026-10-24 修复：此前 WORKDIR /app 而 package.json 拷到 ./server/，npm ci 直接失败）
WORKDIR /app/server
ENV NODE_ENV=production
# 容器内必须绑 0.0.0.0：默认值是 127.0.0.1（安全默认，见 env.ts），绑死回环
# 的话 Docker 端口映射拿不到连接。镜像内显式放开，宿主机侧由 -p 控制暴露面。
ENV HOST=0.0.0.0
COPY server/package.json server/package-lock.json ./
# 运行态需要运行时依赖（express / zod / sqlite 等）；server/dist 非单文件打包，
# 缺失 node_modules 会导致 MODULE_NOT_FOUND。仅装生产依赖以缩小镜像。
RUN npm ci --omit=dev --no-audit --no-fund
# node:22-alpine 自带 npm 10.9.9 捆绑 cross-spawn@7.0.6（CVE-2026-137199 CRITICAL，修复版 7.1.0），
# 运行时的 RSI 校验会调用 npm/npx，不能删 npm → 固定升级全局 npm 到 12.2.3（依赖树不再含该包）。
# 必须在 npm ci 之后：npm 12 对 lock 中镜像源 resolved 有 EALLOWREMOTE 限制，装依赖仍用自带 npm 10。
RUN npm install -g npm@12.2.3 --no-audit --no-fund && npm cache clean --force && npm -v
COPY --from=server-build /app/server/dist ./dist
COPY --from=client-build /app/client/dist ./dist-client
# 非 root 运行（node:alpine 内置 node 用户 uid=1000）：数据目录与工作区目录先建好并授权，
# 命名卷首次挂载会继承镜像内目录属主，SQLite 与沙箱工作区才可写。
RUN mkdir -p /app/server/data /app/server/workspace && chown -R node:node /app/server
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/app.js"]
