import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/shared/Providers";
import { SiteHeader } from "@/components/shared/SiteHeader";
import { SiteAnalytics } from "@/components/shared/SiteAnalytics";

const rawAppUrl = process.env.APP_URL || "http://localhost:3000";
const metadataBase = new URL(
  rawAppUrl.startsWith("http") ? rawAppUrl : `https://${rawAppUrl}`
);

const title = "AI Playground: ten GenAI tools in one app";
const description =
  "Resume matching, natural-language SQL, PDF chat with page citations, YouTube Q&A and more, in one Next.js app. Includes Splitzy, an AI expense tracker that is also an Android app.";

// The share image comes from app/opengraph-image.tsx and app/twitter-image.tsx;
// Next adds their tags by itself. Pages that set their own title keep it.
export const metadata: Metadata = {
  metadataBase,
  title,
  description,
  applicationName: "AI Playground",
  authors: [{ name: "Mohit Patel", url: "https://mohitpatel.org" }],
  creator: "Mohit Patel",
  openGraph: {
    type: "website",
    siteName: "AI Playground",
    title,
    description,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
};

// Tints the browser bar to the page background (the manifest is app/manifest.ts).
export const viewport: Viewport = {
  themeColor: "#05060a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased">
        <Providers>
          <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 sm:px-6">
            <SiteHeader />
            <main className="flex-1 py-8">{children}</main>
            <footer className="border-t border-zinc-800 py-6 text-center text-xs text-zinc-500">
              Built by{" "}
              <a
                href="https://mohitpatel.org"
                target="_blank"
                rel="author noopener"
                className="font-medium text-zinc-300 hover:text-white hover:underline"
              >
                Mohit Patel
              </a>{" "}
              with Next.js, Tailwind & Gemini — free tier friendly.
            </footer>
          </div>
        </Providers>
        <SiteAnalytics />
      </body>
    </html>
  );
}
