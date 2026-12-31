import type { MetadataRoute } from "next";

// Lets the site be installed to a phone's home screen or as a desktop app.
// Icons are app/icon.svg drawn at the sizes browsers ask for (public/icons).
// Splitzy's page points at its own manifest (public/splitzy.webmanifest), so
// installing from there opens Splitzy, as Add to Home Screen always has.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "AI Playground",
    short_name: "AI Playground",
    description:
      "Ten GenAI tools in one app: resume matching, natural-language SQL, PDF chat, YouTube Q&A and more, plus the Splitzy expense tracker.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The page background and header of the dark theme (app/globals.css).
    background_color: "#05060a",
    theme_color: "#05060a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      {
        name: "Splitzy expense tracker",
        short_name: "Splitzy",
        url: "/projects/expense-tracker",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
