/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The SQL Generator's in-memory database is a native module: load it from
  // node_modules at run time instead of bundling it.
  serverExternalPackages: ["better-sqlite3"],
  experimental: {
    serverActions: { bodySizeLimit: "5mb" },
  },
  // "@/..." imports resolve through tsconfig.json's paths, which Turbopack
  // (the default bundler since Next 16) reads by itself.
};

export default nextConfig;
