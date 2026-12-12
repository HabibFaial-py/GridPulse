import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository root supplies the project's agent instructions.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
