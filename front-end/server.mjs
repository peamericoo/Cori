// Serve only the published Expo export. Never log request paths or query strings.
import { createServer } from "node:http";
import { readdirSync, createReadStream, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const files = new Map();
function list(dir, prefix) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name),
      url = prefix + "/" + entry.name;
    if (entry.isDirectory()) list(path, url);
    else if (entry.isFile()) files.set(url, path);
  }
}
list(root, "");
if (!files.has("/index.html") || !files.has("/sw.js")) throw new Error("Exportação incompleta");
const types = {
  ".wav": "audio/wav",
  ".js": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
};
const api = new URL(process.env.EXPO_PUBLIC_API_URL);
if (
  (api.protocol !== "https:" &&
    !(api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname))) ||
  api.username ||
  api.password ||
  api.search ||
  api.hash ||
  api.pathname !== "/"
)
  throw new Error("Configure a origem HTTPS da API.");
const cors = api.origin,
  ws = cors.replace(/^http/, "ws");
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; connect-src 'self' " +
  cors +
  " " +
  ws +
  "; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
// Keep the renewal cookie on the installed PWA's origin when the API is on a
// separate site. Only these three fixed POSTs may use this first-party path.
const sessionPaths = new Set(["/auth/remember", "/auth/resume", "/auth/forget"]);
async function deviceSession(req, res) {
  const origin = req.headers.origin;
  const expected = (api.protocol === "https:" ? "https://" : "http://") + req.headers.host;
  if (
    origin !== expected ||
    (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") ||
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json"
  ) {
    res.writeHead(403);
    return res.end();
  }
  const length = Number(req.headers["content-length"]);
  if (!Number.isInteger(length) || length < 2 || length > 8192) {
    res.writeHead(400);
    return res.end();
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const headers = { "content-type": "application/json", origin };
  const cookieName = api.protocol === "https:" ? "__Host-cori-refresh" : "cori-local-refresh";
  if (req.url === "/auth/remember") {
    if (req.headers.authorization) headers.authorization = req.headers.authorization;
  } else {
    const cookie = req.headers.cookie?.split(/;\s*/).find((v) => v.startsWith(cookieName + "="));
    if (cookie) headers.cookie = cookie;
  }
  const upstream = await fetch(new URL(req.url, api), {
    method: "POST",
    headers,
    body: Buffer.concat(chunks),
    redirect: "error",
    signal: AbortSignal.timeout(9500),
  });
  const raw = await upstream.text();
  if (!upstream.headers.get("content-type")?.startsWith("application/json")) {
    res.writeHead(502);
    return res.end();
  }
  const cookie = upstream.headers.getSetCookie().find((v) => v.startsWith(cookieName + "="));
  if (cookie) res.setHeader("Set-Cookie", cookie);
  res.writeHead(upstream.status, { "Content-Type": "application/json" });
  res.end(raw);
}

const server = createServer((req, res) => {
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST" && sessionPaths.has(req.url)) {
    return deviceSession(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
  }
  if (req.method !== "HEAD" && req.method !== "GET") {
    res.writeHead(405);
    return res.end();
  }
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const file = files.get(path) ?? (!extname(path) ? files.get("/index.html") : undefined);
  if (!file || !types[extname(file)]) {
    res.writeHead(404);
    return res.end();
  }
  const immutable = path.startsWith("/_expo/static/") && file !== files.get("/index.html");
  const artwork =
    /^\/((?:greece|patterns)\/[a-z0-9]+\.webp|guide\/cori[0-9]+\.png|icons\/cori-[0-9]+\.png)$/.test(
      path,
    );
  res.writeHead(200, {
    "Content-Type": types[extname(file)],
    "Content-Length": statSync(file).size,
    "Cache-Control": immutable
      ? "public, max-age=31536000, immutable"
      : artwork
        ? "public, max-age=86400, stale-while-revalidate=604800"
        : "no-store",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
});
server.listen(Number(process.env.PORT || 8090), process.env.HOST || "127.0.0.1");
