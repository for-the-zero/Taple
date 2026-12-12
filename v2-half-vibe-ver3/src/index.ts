import { serve } from "bun";
import { existsSync } from "node:fs";
import { join, normalize } from "node:path";
import index from "./index.html";

const root = join(import.meta.dir, "..");

function staticHandler(req: Request): Response {
  const pathname = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^[/\\]+/, "");
  const path = join(root, pathname);
  if (!existsSync(path)) return new Response("Not Found", { status: 404 });
  return new Response(Bun.file(path));
}

const server = serve({
  routes: {
    "/old/*": staticHandler,
    "/assets/*": staticHandler,
    "/*": index,
  },
  development: process.env.NODE_ENV !== "production" && {
    hmr: true,
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
