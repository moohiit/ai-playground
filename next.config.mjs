// Sent with every response: pages, API routes and static files.
//
// The Content-Security-Policy only covers what cannot break the app: no site
// may frame these pages (clickjacking), no plugins, no <base> pointing
// elsewhere, and forms submit only here. Scripts, styles, images and
// connections are deliberately left open: the pages rely on Next's inline
// scripts, Web Analytics, YouTube's player and images from other sites. A
// nonce-based script policy would be the next step.
//
// Permissions-Policy keeps the microphone for this site itself (the Voice
// Assistant and Splitzy's voice entry) and turns off what nothing here uses.
// The receipt scan picks a photo through a file input, which needs no camera
// permission. Features the embedded YouTube player asks for (autoplay,
// fullscreen, picture-in-picture) are left alone.
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=()",
  },
];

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
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
