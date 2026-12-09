import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// BASE_PATH is "/traffic-watch/" on GitHub Pages (set by the deploy workflow), "/" locally.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react()],
});
