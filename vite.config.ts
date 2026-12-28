import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The built app may only talk to itself and to Anthropic.
const csp = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  "connect-src 'self' https://api.anthropic.com", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join("; ");

export default defineConfig({
  base: "./", // works at any GitHub Pages address
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "csp",
      apply: "build",
      transformIndexHtml: (html) => html.replace("<!--CSP-->", `<meta http-equiv="Content-Security-Policy" content="${csp}" />`),
    },
    VitePWA({
      registerType: "prompt", // never reload by surprise while items are being checked
      workbox: { globPatterns: ["**/*.{js,css,html,woff2,png,svg}"] },
      manifest: {
        id: "./",
        name: "Little Wardrobe",
        short_name: "Wardrobe",
        description: "Track your children's clothes, sizes and gaps.",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#faf6ec",
        theme_color: "#faf6ec",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
});
