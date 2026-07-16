import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@jeremie/chat-core", "@jeremie/chat-ai-sdk"],
};

export default nextConfig;
