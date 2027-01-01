/**
 * What Vercel Web Analytics is told about a page view. Query strings and
 * fragments are dropped (they can carry email-verification tokens, sign-in
 * redirects and similar), and a group share link's id is replaced by a
 * placeholder, so the analytics hold page paths and nothing that opens data.
 */
export function analyticsUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.split(/[?#]/)[0];
  }
  const path = url.pathname.replace(/^\/share\/[^/]+/, "/share/[shareId]");
  return `${url.origin}${path}`;
}
