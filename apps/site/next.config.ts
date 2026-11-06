import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Plain HTML, CSS and assets in out/, servable by any static host.
  output: "export",
  // No image server in a static export.
  images: { unoptimized: true },
}

export default nextConfig
