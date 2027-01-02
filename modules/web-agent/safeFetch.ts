import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, type Readable, type Transform } from "node:stream";
import zlib from "node:zlib";
import { ApiError } from "@/lib/apiError";

/**
 * Fetches a page for the Web Scraping Agent without letting a visitor point
 * the server at its own network.
 *
 * The URL a visitor types is only the first of several places the server may
 * end up: the name can resolve to a private address (169.254.169.254.nip.io),
 * the page can redirect, and a name can resolve differently a moment later.
 * So every hop is checked, redirects are followed here rather than by the
 * HTTP client, every address a name resolves to must be public, and the
 * connection goes to the address that was checked, not to a fresh lookup.
 */

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export const PRIVATE_ADDRESS = "This URL points to a private network address";

/* ───────── addresses ───────── */

// Special-purpose IPv4 ranges (RFC 6890 and later). None of them is a public
// website; several are how a server reaches itself, its neighbours or its
// cloud provider's metadata service.
const BLOCKED_V4: [string, number][] = [
  ["0.0.0.0", 8], // "this network", including the unspecified address
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT (Alibaba Cloud metadata is 100.100.100.200)
  ["127.0.0.0", 8], // loopback: all of it, not only 127.0.0.1
  ["169.254.0.0", 16], // link-local, including cloud metadata at 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, including broadcast 255.255.255.255
];

function parseIPv4(s: string): number | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

const BLOCKED_V4_RANGES = BLOCKED_V4.map(([base, bits]) => {
  const size = 2 ** (32 - bits);
  const start = parseIPv4(base)!;
  return [start, start + size - 1] as const;
});

function isBlockedIPv4(n: number): boolean {
  return BLOCKED_V4_RANGES.some(([lo, hi]) => n >= lo && n <= hi);
}

/** The eight 16-bit groups of an IPv6 address, or null if it is not one. */
function parseIPv6(input: string): number[] | null {
  const s = input.split("%")[0]; // drop a zone (fe80::1%eth0)
  if (isIP(s) !== 6) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const groups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (g.includes(".")) {
        const v4 = parseIPv4(g);
        if (v4 === null) return null;
        out.push(Math.floor(v4 / 65536), v4 % 65536);
      } else {
        out.push(parseInt(g, 16));
      }
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

function isBlockedIPv6(g: number[]): boolean {
  const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  const embedded = (hi: number, lo: number) => isBlockedIPv4(hi * 65536 + lo);

  // Forms that carry an IPv4 address: judge them by that address.
  if (zero(0, 5) && g[5] === 0xffff) return embedded(g[6], g[7]); // ::ffff:a.b.c.d (mapped)
  if (zero(0, 6)) return embedded(g[6], g[7]); // ::a.b.c.d (compatible), also :: and ::1
  if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return embedded(g[6], g[7]); // ::ffff:0:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4

  // Public IPv6 is 2000::/3. Everything else (unique local fc00::/7,
  // link-local fe80::/10, multicast ff00::/8, 100::/64, 64:ff9b:1::/48, ...)
  // is refused.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && g[1] < 0x200) return true; // 2001::/23 IETF, including Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x3fff && g[1] < 0x1000) return true; // documentation (3fff::/20)
  return false;
}

/**
 * True if the server must not connect to `ip`: loopback, private, link-local,
 * carrier-grade NAT, multicast, unspecified, reserved or documentation ranges,
 * cloud metadata addresses, and IPv6 forms that wrap any of those. Anything
 * that is not an IP address at all is refused too.
 */
export function isBlockedAddress(ip: string): boolean {
  const host = ip.startsWith("[") && ip.endsWith("]") ? ip.slice(1, -1) : ip;
  const v4 = isIP(host) === 4 ? parseIPv4(host) : null;
  if (v4 !== null) return isBlockedIPv4(v4);
  const v6 = parseIPv6(host);
  if (v6) return isBlockedIPv6(v6);
  return true;
}

/* ───────── names ───────── */

const systemResolver: Resolver = async (hostname) => {
  const found = await dnsLookup(hostname, { all: true });
  return found.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

function isLocalName(host: string): boolean {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  );
}

/**
 * The address to connect to for `hostname`, once every address it resolves
 * to has been found public. Refuses (400) otherwise.
 */
export async function resolvePublicAddress(
  hostname: string,
  resolve: Resolver = systemResolver
): Promise<ResolvedAddress> {
  let host = hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  host = host.replace(/\.$/, "");

  const literal = isIP(host.split("%")[0]);
  if (literal) {
    if (isBlockedAddress(host)) throw new ApiError(400, PRIVATE_ADDRESS);
    return { address: host, family: literal === 6 ? 6 : 4 };
  }
  if (!host || isLocalName(host)) throw new ApiError(400, PRIVATE_ADDRESS);

  let found: ResolvedAddress[];
  try {
    found = await resolve(host);
  } catch {
    found = [];
  }
  if (found.length === 0) {
    throw new ApiError(400, "Couldn't find that website. Check the address.");
  }
  // All of them, not the first: the HTTP client may try any of them.
  if (found.some((a) => isBlockedAddress(a.address))) {
    throw new ApiError(400, PRIVATE_ADDRESS);
  }
  return found[0];
}

/* ───────── fetching ───────── */

export type Hop = {
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  body: Readable;
};

export type Getter = (url: URL, pinned: ResolvedAddress, signal: AbortSignal) => Promise<Hop>;

/**
 * One GET, connecting to `pinned` whatever `url`'s name resolves to now. The
 * request still carries the name (Host header, TLS server name and
 * certificate check), so the site answers as usual.
 */
export const requestPinned: Getter = (url, pinned, signal) =>
  new Promise((resolve, reject) => {
    // Node asks for every address when it may try several (all: true).
    const lookup: LookupFunction = (_hostname, options, callback) => {
      if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
      else callback(null, pinned.address, pinned.family);
    };
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; AIPlayground/1.0; +https://github.com)",
          Accept: "text/html",
          "Accept-Encoding": "gzip, deflate, br",
        },
        lookup,
        // No shared connection pool: each request connects to what it checked.
        agent: false,
        signal,
      },
      (res) =>
        resolve({
          status: res.statusCode ?? 0,
          statusText: res.statusMessage ?? "",
          headers: res.headers,
          body: res,
        })
    );
    req.on("error", reject);
    req.end();
  });

function parseHttpUrl(raw: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new ApiError(400, "Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(400, "Only HTTP and HTTPS URLs are allowed");
  }
  return url;
}

function header(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function decoded(body: Readable, encoding: string): Readable {
  let decoder: Transform;
  switch (encoding.trim().toLowerCase()) {
    case "":
    case "identity":
      return body;
    case "gzip":
    case "x-gzip":
      decoder = zlib.createGunzip();
      break;
    case "deflate":
      decoder = zlib.createInflate();
      break;
    case "br":
      decoder = zlib.createBrotliDecompress();
      break;
    default:
      body.destroy();
      throw new ApiError(502, `The page was sent with an encoding the agent can't read (${encoding}).`);
  }
  // pipeline, not pipe: a failure on either side (a timeout, a broken
  // stream) ends the other too, instead of leaving the reader waiting.
  pipeline(body, decoder, () => {});
  return decoder;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export type FetchedPage = { url: string; contentType: string; text: string };

export type FetchOptions = {
  /** Most bytes read from the page, after decompression. */
  maxBytes?: number;
  maxRedirects?: number;
  /** For the whole fetch: every hop and the body. */
  timeoutMs?: number;
  /** Content types accepted (prefix match, e.g. "text/html"). */
  accept?: string[];
  resolve?: Resolver;
  get?: Getter;
};

function tooLarge(maxBytes: number): ApiError {
  const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
  return new ApiError(422, `That page is larger than ${mb} MB, more than the agent reads.`);
}

export async function fetchPublicPage(rawUrl: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 5;
  const accept = opts.accept ?? ["text/html", "text/plain"];
  const get = opts.get ?? requestPinned;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 15_000);

  const timedOut = (err: unknown) =>
    signal.aborted ||
    (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError"));

  let url = parseHttpUrl(rawUrl);
  for (let redirects = 0; ; redirects++) {
    const pinned = await resolvePublicAddress(url.hostname, opts.resolve);

    let res: Hop;
    try {
      res = await get(url, pinned, signal);
    } catch (err) {
      if (timedOut(err)) throw new ApiError(504, "The page took too long to respond.");
      throw new ApiError(502, "Couldn't reach that page.");
    }

    if (REDIRECTS.has(res.status)) {
      res.body.destroy();
      const location = header(res.headers.location);
      if (!location) throw new ApiError(502, "The page redirected without saying where to.");
      if (redirects >= maxRedirects) throw new ApiError(502, "The page redirected too many times.");
      url = parseHttpUrl(location, url);
      continue;
    }

    if (res.status < 200 || res.status >= 300) {
      res.body.destroy();
      throw new ApiError(502, `Failed to fetch URL: ${res.status} ${res.statusText}`.trim());
    }

    const contentType = header(res.headers["content-type"]);
    if (!accept.some((t) => contentType.toLowerCase().includes(t))) {
      res.body.destroy();
      throw new ApiError(422, `URL returned ${contentType || "no content type"}. Only HTML pages are supported.`);
    }

    const encoding = header(res.headers["content-encoding"]);
    const declared = Number(header(res.headers["content-length"]));
    if (!encoding && Number.isFinite(declared) && declared > maxBytes) {
      res.body.destroy();
      throw tooLarge(maxBytes);
    }

    const stream = decoded(res.body, encoding);
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        total += buf.length;
        if (total > maxBytes) throw tooLarge(maxBytes);
        chunks.push(buf);
      }
    } catch (err) {
      res.body.destroy();
      stream.destroy();
      if (err instanceof ApiError) throw err;
      if (timedOut(err)) throw new ApiError(504, "The page took too long to respond.");
      throw new ApiError(502, "Couldn't read that page.");
    }

    return {
      url: url.toString(),
      contentType,
      text: new TextDecoder("utf-8").decode(Buffer.concat(chunks)),
    };
  }
}
