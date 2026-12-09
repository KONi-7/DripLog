import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";

const port = Number(process.env.PORT ?? 4173);
const origin = `http://localhost:${port}`;
const appFiles = new Set([
  "/index.html",
  "/styles.css",
  "/app.js",
  "/brew.js",
  "/sw.js",
  "/manifest.webmanifest",
]);
const assetPath = /^\/assets\/[a-z0-9][a-z0-9._-]*\.(?:svg|png|jpe?g|webp|woff2)$/i;
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function sendError(response, status, message, headers = {}) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  response.end(message);
}

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendError(response, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
    return;
  }

  let path;
  try {
    ({ pathname: path } = new URL(request.url, origin));
  } catch {
    sendError(response, 400, "Bad Request");
    return;
  }

  if (path === "/") {
    path = "/index.html";
  }
  if (!appFiles.has(path) && !assetPath.test(path)) {
    sendError(response, 404, "Not Found");
    return;
  }

  try {
    const fileUrl = new URL(`.${path}`, import.meta.url);
    const file = await readFile(fileUrl);
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(path).toLowerCase()],
      "Content-Length": file.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : file);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendError(response, 404, "Not Found");
    } else {
      console.error(error);
      sendError(response, 500, "Internal Server Error");
    }
  }
});

server.listen(port, "localhost", () => {
  console.log(`DripLog: http://localhost:${server.address().port}`);
});
