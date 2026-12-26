import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 개발 중에는 Vite(5173)가 화면을, 웹 서버(8080)가 /api 와 /auth 를 맡는다.
// dev:mock 의 웹 서버 포트를 MOCK_PORT 로 바꿨으면 그쪽으로 연결한다.
const server = process.env.DEV_SERVER_URL ?? `http://localhost:${process.env.MOCK_PORT ?? 8080}`;

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    // 작은 글꼴을 CSS 안에 data: 주소로 넣으면 서버의 CSP(default-src 'self')가 막으므로, 항상 파일로 내보낸다.
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy: { "/api": server, "/auth": server },
  },
});
