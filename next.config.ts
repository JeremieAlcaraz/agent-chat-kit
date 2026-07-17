import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@jeremie/chat-core",
    "@jeremie/chat-ai-sdk",
    "@jeremie/chat-http",
  ],
};

export default nextConfig;
