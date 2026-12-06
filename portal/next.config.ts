import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // The shared UI package ships TypeScript source.
  transpilePackages: ["@monashautomation/ui"],
  // Native-ish server libraries: load from node_modules instead of bundling.
  serverExternalPackages: ["ws", "undici", "pino"],
  // Addresses from before the infrastructure menu was reorganised.
  async redirects() {
    return [
      { source: "/infra/gpus", destination: "/infra/machines/gpus", permanent: false },
      { source: "/infra/network", destination: "/infra/clusters", permanent: false },
      { source: "/infra/images", destination: "/infra/library", permanent: false },
      { source: "/infra/audit", destination: "/infra/activity?show=changes", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
