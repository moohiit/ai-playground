"use client";

import { Analytics } from "@vercel/analytics/next";

import { analyticsUrl } from "@/lib/analyticsUrl";

/**
 * Vercel Web Analytics: page views counted without cookies. Only the page
 * path is sent (see lib/analyticsUrl.ts). Nothing is sent outside Vercel
 * deployments, so local development is not counted.
 */
export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: analyticsUrl(event.url) })} />;
}
