import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // own-voice recordings (up to 5 MB) are uploaded through a server action
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
