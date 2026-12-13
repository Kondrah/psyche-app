import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Tauri espera uma porta fixa e não deve ter a saída do terminal limpa.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
