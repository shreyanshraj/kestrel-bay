import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` generate AGENTS.md (hints for AI coding agents).
  agentRules: false,
};

export default nextConfig;
