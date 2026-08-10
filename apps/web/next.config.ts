import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  /**
   * Workspace packages ship raw TypeScript rather than compiled output, so Next has to
   * compile them itself. This is what removes the "build the library before you can run
   * the app" step during development.
   */
  transpilePackages: ["@lumen/shared", "@lumen/core"],
};

export default nextConfig;
