/**
 * The Web Scraping Agent must not fetch anything on the server's own network:
 * not by address, not by a name that resolves there, not through a redirect,
 * and it must stop reading a page that is too large. Names are resolved by a
 * stand-in and pages come from stand-ins, so nothing here leaves the machine
 * (the last test talks to a server on this machine's loopback).
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import {
  fetchPublicPage,
  isBlockedAddress,
  requestPinned,
  resolvePublicAddress,
  type Getter,
  type Hop,
  type ResolvedAddress,
  type Resolver,
} from "../modules/web-agent/safeFetch";

const BLOCKED = [
  // IPv4
  "127.0.0.1", "127.0.0.2", "127.255.255.254", "0.0.0.0", "0.1.2.3",
  "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.100.100.200", "100.127.255.255",
  "169.254.169.254", "169.254.0.1", "172.16.0.1", "172.31.255.255",
  "192.168.0.1", "192.168.255.255", "192.0.0.170", "192.0.2.1", "192.88.99.1",
  "198.18.0.1", "198.19.255.255", "198.51.100.7", "203.0.113.9",
  "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
  // IPv6
  "::", "::1", "[::1]", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe",
  "[::ffff:a9fe:a9fe]", "::ffff:10.0.0.1", "::ffff:192.168.1.1", "0:0:0:0:0:ffff:7f00:2",
  "::127.0.0.1", "::a9fe:a9fe", "::ffff:0:a9fe:a9fe", "64:ff9b::a9fe:a9fe",
  "64:ff9b::10.0.0.1", "64:ff9b:1::1", "2002:7f00:1::", "2002:a9fe:a9fe::1",
  "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%eth0", "fec0::1", "ff02::1",
  "2001:db8::1", "2001::1", "2001:2::1", "100::1", "3fff::1",
  // not addresses at all
  "", "localhost", "example.com", "256.0.0.1", "1.2.3", "1.2.3.4.5", "::g",
];

const ALLOWED = [
  "8.8.8.8", "1.1.1.1", "93.184.215.14", "100.63.255.255", "100.128.0.0",
  "172.15.255.255", "172.32.0.0", "192.169.0.1", "169.253.255.255", "169.255.0.1",
  "198.17.255.255", "198.20.0.0", "223.255.255.255", "11.0.0.1", "126.255.255.255",
  "2606:4700:4700::1111", "2a00:1450:4001:82a::200e", "[2606:4700:4700::1111]",
  "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1", "2400:cb00::1",
];

test("private, local and special addresses are refused", () => {
  for (const ip of BLOCKED) assert.equal(isBlockedAddress(ip), true, ip);
});

test("public addresses are allowed", () => {
  for (const ip of ALLOWED) assert.equal(isBlockedAddress(ip), false, ip);
});

/* ───────── names ───────── */

function resolver(table: Record<string, string[]>): Resolver & { asked: string[] } {
  const asked: string[] = [];
  const fn = (async (host: string) => {
    asked.push(host);
    const found = table[host];
    if (!found) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return found.map((address): ResolvedAddress => ({ address, family: address.includes(":") ? 6 : 4 }));
  }) as unknown as Resolver & { asked: string[] };
  fn.asked = asked;
  return fn;
}

async function refused(p: Promise<unknown>, status: number, pattern: RegExp) {
  await assert.rejects(p, (err: unknown) => {
    const e = err as { status?: number; message?: string };
    assert.equal(e.status, status, e.message);
    assert.match(e.message ?? "", pattern);
    return true;
  });
}

test("a name that resolves to a private address is refused", async () => {
  const table = {
    "169.254.169.254.nip.io": ["169.254.169.254"],
    "127.0.0.1.nip.io": ["127.0.0.1"],
    "10.0.0.1.sslip.io": ["10.0.0.1"],
    "v6.example": ["fd00::1"],
    "mapped.example": ["::ffff:a9fe:a9fe"],
  };
  const dns = resolver(table);
  for (const name of Object.keys(table)) {
    await refused(resolvePublicAddress(name, dns), 400, /private network/);
  }
  assert.deepEqual(dns.asked, Object.keys(table));
});

test("a name is refused if any of its addresses is private", async () => {
  const dns = resolver({ "mixed.example": ["93.184.215.14", "10.0.0.7"] });
  await refused(resolvePublicAddress("mixed.example", dns), 400, /private network/);
});

test("a public name resolves to its first address", async () => {
  const dns = resolver({ "example.com": ["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"] });
  assert.deepEqual(await resolvePublicAddress("Example.COM.", dns), { address: "93.184.215.14", family: 4 });
});

test("local names are refused without asking DNS", async () => {
  const dns = resolver({});
  for (const name of ["localhost", "LOCALHOST.", "app.localhost", "printer.local", "metadata.google.internal", "router.home.arpa"]) {
    await refused(resolvePublicAddress(name, dns), 400, /private network/);
  }
  assert.deepEqual(dns.asked, []);
});

test("address literals are checked without asking DNS", async () => {
  const dns = resolver({});
  await refused(resolvePublicAddress("127.0.0.2", dns), 400, /private network/);
  await refused(resolvePublicAddress("[::ffff:a9fe:a9fe]", dns), 400, /private network/);
  assert.deepEqual(await resolvePublicAddress("[2606:4700:4700::1111]", dns), { address: "2606:4700:4700::1111", family: 6 });
  assert.deepEqual(dns.asked, []);
});

test("a name that does not resolve gets a plain answer", async () => {
  await refused(resolvePublicAddress("no-such-site.example", resolver({})), 400, /couldn't find/i);
  await refused(resolvePublicAddress("empty.example", async () => []), 400, /couldn't find/i);
});

/* ───────── fetching ───────── */

const PUBLIC_DNS = resolver({
  "example.com": ["93.184.215.14"],
  "www.example.com": ["93.184.215.15"],
  "evil.example": ["93.184.215.16"],
  "internal.nip.io": ["10.0.0.5"],
});

function hop(status: number, headers: Record<string, string>, body: Buffer | string = ""): Hop {
  return { status, statusText: "", headers, body: Readable.from([Buffer.from(body)]) };
}

type Seen = { url: string; pinned: ResolvedAddress };
function pages(answer: (url: URL) => Hop): Getter & { seen: Seen[] } {
  const seen: Seen[] = [];
  const fn = (async (url: URL, pinned: ResolvedAddress) => {
    seen.push({ url: url.toString(), pinned });
    return answer(url);
  }) as unknown as Getter & { seen: Seen[] };
  fn.seen = seen;
  return fn;
}

const html = (text: string) => hop(200, { "content-type": "text/html; charset=utf-8" }, text);

test("URL spellings of private addresses are refused before any request", async () => {
  const get = pages(() => assert.fail("must not connect"));
  for (const url of [
    "http://2130706433/", "http://0x7f.0.0.1/", "http://127.1/", "http://0177.0.0.1/",
    "http://[::ffff:127.0.0.1]/", "http://[::ffff:a9fe:a9fe]/latest/meta-data/",
    "http://169.254.169.254/", "http://[::1]:3000/", "http://localhost:3000/",
    "http://internal.nip.io/",
  ]) {
    await refused(fetchPublicPage(url, { resolve: PUBLIC_DNS, get }), 400, /private network/);
  }
  assert.equal(get.seen.length, 0);
});

test("only http and https are fetched", async () => {
  const get = pages(() => assert.fail("must not connect"));
  for (const url of ["file:///etc/passwd", "ftp://example.com/", "gopher://example.com/", "data:text/html,hi"]) {
    await refused(fetchPublicPage(url, { resolve: PUBLIC_DNS, get }), 400, /only http/i);
  }
  await refused(fetchPublicPage("not a url", { resolve: PUBLIC_DNS, get }), 400, /invalid url/i);
});

test("the connection goes to the address that was checked", async () => {
  const get = pages(() => html("<p>hi</p>"));
  const page = await fetchPublicPage("https://example.com/a", { resolve: PUBLIC_DNS, get });
  assert.equal(page.text, "<p>hi</p>");
  assert.deepEqual(get.seen, [{ url: "https://example.com/a", pinned: { address: "93.184.215.14", family: 4 } }]);
});

test("a redirect to a private address is refused", async () => {
  for (const location of [
    "http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/",
    "http://[::ffff:a9fe:a9fe]/", "http://internal.nip.io/", "http://localhost/",
  ]) {
    const get = pages((url) =>
      url.hostname === "example.com" ? hop(302, { location }) : assert.fail(`followed to ${url}`),
    );
    await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get }), 400, /private network/);
    assert.equal(get.seen.length, 1, location);
  }
});

test("a redirect to another scheme is refused", async () => {
  const get = pages(() => hop(307, { location: "file:///etc/passwd" }));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get }), 400, /only http/i);
});

test("public redirects are followed, relative ones included, each hop re-checked", async () => {
  const get = pages((url) => {
    if (url.toString() === "http://example.com/") return hop(301, { location: "https://www.example.com/start" });
    if (url.toString() === "https://www.example.com/start") return hop(302, { location: "/end?x=1" });
    if (url.toString() === "https://www.example.com/end?x=1") return html("done");
    return assert.fail(`unexpected ${url}`);
  });
  const page = await fetchPublicPage("http://example.com/", { resolve: PUBLIC_DNS, get });
  assert.equal(page.text, "done");
  assert.equal(page.url, "https://www.example.com/end?x=1");
  assert.deepEqual(get.seen.map((s) => s.pinned.address), ["93.184.215.14", "93.184.215.15", "93.184.215.15"]);
});

test("redirects stop after five", async () => {
  let n = 0;
  const get = pages(() => hop(302, { location: `/loop/${++n}` }));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get }), 502, /too many/);
  assert.equal(get.seen.length, 6);
});

test("a page over the size cap is not read to the end", async () => {
  const big = "x".repeat(64 * 1024);
  let produced = 0;
  const endless = new Readable({
    read() {
      produced += big.length;
      this.push(produced > 50 * 1024 * 1024 ? null : big);
    },
  });
  const get = pages(() => ({ status: 200, statusText: "OK", headers: { "content-type": "text/html" }, body: endless }));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get, maxBytes: 2 * 1024 * 1024 }), 422, /larger than 2 MB/);
  assert.ok(produced < 4 * 1024 * 1024, `read ${produced} bytes`);
});

test("a declared length over the cap is refused up front", async () => {
  const get = pages(() => hop(200, { "content-type": "text/html", "content-length": String(3 * 1024 * 1024) }, "tiny"));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get }), 422, /larger than/);
});

test("the cap counts decompressed bytes, so a small gzip bomb is stopped", async () => {
  const bomb = gzipSync(Buffer.alloc(20 * 1024 * 1024, 0x61));
  assert.ok(bomb.length < 100 * 1024);
  const get = pages(() => hop(200, { "content-type": "text/html", "content-encoding": "gzip" }, bomb));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get }), 422, /larger than/);
});

test("gzip pages are decoded", async () => {
  const get = pages(() => hop(200, { "content-type": "text/html", "content-encoding": "gzip" }, gzipSync("<h1>Hello</h1>")));
  assert.equal((await fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get })).text, "<h1>Hello</h1>");
});

test("non-HTML and error pages are refused with a readable message", async () => {
  const pdf = pages(() => hop(200, { "content-type": "application/pdf" }, "%PDF"));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get: pdf }), 422, /only html/i);
  const gone = pages(() => ({ ...hop(500, {}), statusText: "Internal Server Error" }));
  await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get: gone }), 502, /500 Internal Server Error/);
});

test("a page that never answers times out", async () => {
  const get: Getter = (_url, _pinned, signal) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  // The timeout's timer does not keep the process alive by itself; an open
  // connection would, so stand in for one.
  const open = setTimeout(() => {}, 5000);
  try {
    await refused(fetchPublicPage("https://example.com/", { resolve: PUBLIC_DNS, get, timeoutMs: 50 }), 504, /too long/);
  } finally {
    clearTimeout(open);
  }
});

test("the real request connects to the pinned address, not to a new lookup", async () => {
  let host = "";
  const server = http.createServer((req, res) => {
    host = req.headers.host ?? "";
    res.writeHead(200, { "content-type": "text/html" });
    res.end("pinned");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const { port } = server.address() as { port: number };
    // This name does not exist; the request can only arrive through the pin.
    const url = new URL(`http://pinned.invalid:${port}/`);
    const res = await requestPinned(url, { address: "127.0.0.1", family: 4 }, AbortSignal.timeout(5000));
    let body = "";
    for await (const chunk of res.body) body += chunk;
    assert.equal(res.status, 200);
    assert.equal(body, "pinned");
    assert.equal(host, `pinned.invalid:${port}`);
  } finally {
    server.close();
  }
});
