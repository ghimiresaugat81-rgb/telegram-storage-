import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  resolve: {
    alias: {
      "@tauri-apps/api/core": path.resolve(__dirname, "src/lib/tauri/core.ts"),
      "@tauri-apps/api/event": path.resolve(__dirname, "src/lib/tauri/event.ts"),
      "@tauri-apps/plugin-store": path.resolve(__dirname, "src/lib/tauri/store.ts"),
      "@tauri-apps/plugin-dialog": path.resolve(__dirname, "src/lib/tauri/dialog.ts"),
      "@tauri-apps/plugin-shell": path.resolve(__dirname, "src/lib/tauri/shell.ts"),
      "@tauri-apps/plugin-updater": path.resolve(__dirname, "src/lib/tauri/updater.ts"),
      "@tauri-apps/plugin-process": path.resolve(__dirname, "src/lib/tauri/process.ts"),
      "@tauri-apps/plugin-fs": path.resolve(__dirname, "src/lib/tauri/fs.ts"),
    },
  },
  server: {
    port: 5000,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
