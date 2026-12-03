import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` / `next build` write AGENTS.md (hints for AI coding agents).
  // Two separate switches: agentRules (docs hints) and agentUpgrade (upgrade reminders).
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
