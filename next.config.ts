import type { NextConfig } from "next";

const isVercel = process.env.VERCEL === "1";

const nextConfig: NextConfig = {
  ...(isVercel ? {} : { output: "export" as const }),
  basePath: "/naranusa",
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
