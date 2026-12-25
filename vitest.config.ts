import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // 테스트에서 화면(.tsx)을 불러올 수 있게 JSX 를 변환한다 (tsconfig 는 preserve)
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
