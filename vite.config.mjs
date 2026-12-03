import { defineConfig } from "vite";
// The local data plugin applies the verified grading decisions before indexing.
import { rankbitData } from "./server/rankbit-data.mjs";

export default defineConfig(({ mode }) => ({
  plugins: mode === "mock" ? [] : [rankbitData()],
  server: {
    watch: { ignored: ["**/data/**", "**/.rankbit-mock-build/**"] },
    fs: { deny: ["**/.env*", "**/.git/**", "**/data/**", "**/*.{crt,pem}"] },
  },
}));
