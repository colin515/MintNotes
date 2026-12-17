import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ["linkedom/worker"] },
  server: { port: 1420, strictPort: true },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("highlight.js") || id.includes("lowlight"))
            return "languages";
          if (id.includes("/node_modules/zod/")) return "agent-schema";
          if (id.includes("node_modules") && !id.includes("lucide"))
            return "vendor";
        },
      },
    },
  },
});
