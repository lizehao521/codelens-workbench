import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // 合并入口：静态产物挂在主服务 /evo/ 下；API 反代 /evo/api → 推演后端（去掉 /evo 前缀）。
  base: '/evo/',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/evo/api': {
        target: 'http://127.0.0.1:5174',
        rewrite: (path) => path.replace(/^\/evo/, ''),
      },
    },
  },
  build: { outDir: 'dist' },
});
