/**
 * [INPUT]: Uses NextConfig from next.
 * [OUTPUT]: Exports the frontend's Next.js configuration.
 * [POS]: Enables React strict mode and Go route discovery in the frontend.
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactStrictMode: true,
  experimental: {
    goRoutes: true,
  },
};

export default nextConfig;
