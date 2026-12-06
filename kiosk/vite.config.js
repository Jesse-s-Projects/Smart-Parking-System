import { fileURLToPath } from "node:url";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";

const repository = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [repository, searchForWorkspaceRoot(process.cwd())] } },
});
