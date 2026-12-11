import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://fudia.pe",
  output: "static",
  compressHTML: true,
  vite: {
    plugins: [tailwindcss()],
  },
});
