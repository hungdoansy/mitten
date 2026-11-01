import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Plain HTML, CSS and assets in out/, servable by any static host.
  output: "export",
  // GitHub Pages serves a project site under /<repo>, so the Pages workflow sets
  // SITE_BASE_PATH=/mitten; locally the site lives at the root.
  basePath: process.env.SITE_BASE_PATH || "",
  // No image server in a static export.
  images: { unoptimized: true },
}

export default nextConfig
