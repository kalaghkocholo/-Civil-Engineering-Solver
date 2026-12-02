import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const basePath = process.env.CIVIL_Q4_SMOKE_BASE_PATH ?? "/civil-q4-preview/";
assert.ok(basePath.startsWith("/") && basePath.endsWith("/"), "Preview base path must start and end with '/'.");
const port = Number(process.env.PORT ?? 4173);
const distRoot = path.resolve("dist");
const vercelConfig = JSON.parse(await readFile("vercel.json", "utf8"));
const headerRule = vercelConfig.headers?.find(rule => rule.source === "/(.*)");
const csp = headerRule?.headers?.find(header => header.key.toLowerCase() === "content-security-policy")?.value;
assert.equal(typeof csp, "string", "vercel.json must define a Content-Security-Policy header.");
for (const directive of [
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'"
]) {
  assert.ok(csp.includes(directive), "Vercel CSP is missing required directive: " + directive);
}

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (!pathname.startsWith(basePath)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  if (pathname === basePath + "favicon.ico") {
    response.writeHead(204, { "Content-Security-Policy": csp });
    response.end();
    return;
  }

  let relativePath;
  try {
    relativePath = decodeURIComponent(pathname.slice(basePath.length));
  } catch {
    response.writeHead(400);
    response.end("Invalid URL path");
    return;
  }
  if (!relativePath || relativePath.endsWith("/")) relativePath += "index.html";
  const filePath = path.resolve(distRoot, relativePath);
  if (!filePath.startsWith(distRoot + path.sep)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Type": contentTypes[path.extname(filePath)] ?? "application/octet-stream"
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Security-Policy": csp });
    response.end("Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log("Serving production dist at http://127.0.0.1:" + port + basePath + " with Vercel CSP.");
});
