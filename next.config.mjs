import { generateServiceWorkerFile } from "./scripts/generate-sw.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
    ];
  },
  webpack(config, { isServer, dev, buildId }) {
    if (!isServer && !dev) {
      config.plugins.push({
        apply(compiler) {
          compiler.hooks.done.tap("LpsGenerateServiceWorkerPlugin", () => {
            try {
              generateServiceWorkerFile(process.cwd(), buildId);
            } catch (err) {
              console.warn("[LPS PWA] Aviso ao gerar sw.js no webpack:", err);
            }
          });
        },
      });
    }
    return config;
  },
};

export default nextConfig;
