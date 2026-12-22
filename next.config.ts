import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    resolveAlias: {
      // For wasmoon, the Lua engine of the PopTracker tab.
      module: { browser: "./src/lib/poptracker/empty-module.ts" },
    },
  },
  experimental: {
    optimizePackageImports: ["@mantine/core", "@mantine/hooks"],
  },
};

export default nextConfig;
