import { defineConfig } from "vite";

// base "./" supaya hasil build jalan di GitHub Pages (sub-path) maupun Netlify.
export default defineConfig({
  base: "./",
  test: {
    environment: "node",
    include: ["tests/**/*.test.js"],
  },
});
