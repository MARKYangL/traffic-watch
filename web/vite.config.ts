import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative asset paths: the built site works under any path (/traffic-watch/ on Pages, / locally),
// so a repository rename can never leave the page pointing at assets that are not there.
// Routing is by hash, so no page needs to know its own base.
export default defineConfig({
  base: process.env.BASE_PATH ?? "./",
  plugins: [react()],
});
