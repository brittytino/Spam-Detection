// Serves dist/ with the headers and rewrites from vercel.json, to test what production will do.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";
const root = new URL("../dist/", import.meta.url).pathname;
const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain", ".xml": "application/xml" };
const port = Number(process.env.PORT ?? 4173);
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  for (const rule of config.headers) if (new RegExp(`^${rule.source}$`).test(path)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  if (/^\/api\/[a-z]+$/.test(path)) {
    const module = await import(`../api${path.slice(4)}.js`).catch(() => null);
    const handler = module?.[req.method];
    if (!handler) return res.writeHead(module ? 405 : 404).end();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const answer = await handler(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }) }));
    return res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  }
  const moved = config.redirects.find((r) => r.source === path);
  if (moved) return res.writeHead(308, { location: moved.destination }).end();
  const send = async (file) => {
    const body = await readFile(join(root, file));
    const type = types[extname(file)] ?? "application/octet-stream";
    res.setHeader("content-type", type);
    if (/text|json|xml/.test(type)) { res.setHeader("content-encoding", "gzip"); return res.end(gzipSync(body)); }
    res.end(body);
  };
  try { await send(path === "/" ? "index.html" : path); }
  catch {
    if (new RegExp(`^${config.rewrites[0].source}$`).test(path)) await send("index.html");
    else res.writeHead(404).end("Not found");
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
