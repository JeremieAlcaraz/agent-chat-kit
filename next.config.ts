import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@jeremie/chat-core",
    "@jeremie/chat-actions",
    "@jeremie/chat-ai-sdk",
    "@jeremie/chat-http",
    "@jeremie/chat-ui",
  ],
};

export default nextConfig;
