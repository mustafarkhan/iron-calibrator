import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" so the build works on GitHub Pages under /iron-calibrator/.
export default defineConfig({
  base: "./",
  plugins: [react()],
});
