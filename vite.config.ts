import { defineConfig } from "vite";

// maplibre-gl 6 loads its worker from a module next to its main file; keep it out of the
// dependency pre-bundle so that relative URL still resolves.
export default defineConfig({
  base: "./",
  server: { port: 5188 },
  optimizeDeps: { exclude: ["maplibre-gl"] },
});
