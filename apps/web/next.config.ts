import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

const config: NextConfig = {
  // Docker builds set BUILD_STANDALONE=1: a self-contained server.js with only the files it needs
  ...(process.env.BUILD_STANDALONE === "1" && { output: "standalone" as const }),
  outputFileTracingRoot: root,
  poweredByHeader: false,
  turbopack: { root },
};

export default config;
