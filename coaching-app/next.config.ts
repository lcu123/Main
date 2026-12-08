import type { NextConfig } from "next";

const config: NextConfig = {
  // Files are stored in Postgres; keep uploads under Vercel's 4.5 MB request cap.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  poweredByHeader: false,
};

export default config;
