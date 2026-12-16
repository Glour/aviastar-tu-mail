import tailwindcss from "@tailwindcss/vite";

export default {
  base: "./",
  build: { assetsInlineLimit: 0 },
  plugins: [tailwindcss()],
};
