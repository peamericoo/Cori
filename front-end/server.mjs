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
const server = createServer((req, res) => {
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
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
