import { defineConfig } from "vite";
import { vendorServe } from "./vite/vendor-serve.ts";

export default defineConfig({
  plugins: [vendorServe()],
  server: { port: 5173, strictPort: false },
  build: {
    target: "es2022",
    rolldownOptions: {
      input: {
        main: "index.html",
        ui: "ui.html",
        tavus: "tavus.html",
        lesson: "lesson.html",
        start: "start.html",
      },
    },
  },
});
