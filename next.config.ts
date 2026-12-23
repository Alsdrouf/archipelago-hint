import type { NextConfig } from "next";

const isDev: boolean = process.env.NODE_ENV === "development";

const contentSecurityPolicy: string = [
  "default-src 'self'",
  // The pages are prerendered, so their inline scripts can't carry a nonce.
  // The Lua engine of the PopTracker tab is WebAssembly. React needs eval in dev.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // Pack images are blobs, Mantine icons are data URLs.
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  // The user picks the Archipelago server, so any WebSocket host is allowed.
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    resolveAlias: {
      // For wasmoon, the Lua engine of the PopTracker tab.
      module: { browser: "./src/lib/poptracker/empty-module.ts" },
    },
  },
  experimental: {
    // A generated game goes through src/proxy.ts to the API, which allows 64 MB.
    proxyClientMaxBodySize: "65mb",
    // Trying an added game can take a while. The API gives up before this.
    proxyTimeout: 130_000,
    optimizePackageImports: ["@mantine/core", "@mantine/hooks"],
  },
  redirects: () => [
    // The login page goes on to the hints for those who are remembered.
    { source: "/", destination: "/login", permanent: false },
  ],
  headers: () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
      ],
    },
  ],
};

export default nextConfig;
