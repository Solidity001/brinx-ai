import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import fs from "node:fs";

function parseDevVars(rootDir: string): Record<string, string> {
  const varsPath = path.join(rootDir, ".dev.vars");
  const out: Record<string, string> = {};
  if (!fs.existsSync(varsPath)) return out;
  const content = fs.readFileSync(varsPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    out[key] = val;
  }
  return out;
}

function cloudflareWorkerApiPlugin(): Plugin {
  return {
    name: "girnt-cloudflare-worker-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/")) {
          return next();
        }
        try {
          const mod = await server.ssrLoadModule("/worker/app.ts");
          const workerApp = mod.createWorkerApp();
          const envVars = {
            ...loadEnv("development", process.cwd(), ""),
            ...parseDevVars(process.cwd()),
          };

          const host = req.headers.host || "localhost:5173";
          const fullUrl = `http://${host}${req.url}`;

          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const bodyBuffer = Buffer.concat(chunks);

          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (Array.isArray(v)) {
              for (const item of v) headers.append(k, item);
            } else if (typeof v === "string") {
              headers.set(k, v);
            }
          }

          const method = req.method || "GET";
          const hasBody = method !== "GET" && method !== "HEAD" && bodyBuffer.length > 0;
          const webReq = new Request(fullUrl, {
            method,
            headers,
            body: hasBody ? bodyBuffer : undefined,
          });

          const waitUntilPromises: Promise<unknown>[] = [];
          const ctx = {
            waitUntil(p: Promise<unknown>) {
              waitUntilPromises.push(p);
            },
            passThroughOnException() {},
          };

          const webRes: Response = await workerApp.fetch(webReq, envVars, ctx);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const arrayBuf = await webRes.arrayBuffer();
          res.end(Buffer.from(arrayBuf));
          Promise.allSettled(waitUntilPromises).catch(() => {});
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              ok: false,
              error: {
                code: "INTERNAL_DEV_ERROR",
                message: err instanceof Error ? err.message : "Worker dev middleware error",
              },
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflareWorkerApiPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@worker": path.resolve(__dirname, "./worker"),
      "@girnt/strategy-schema": path.resolve(__dirname, "./packages/strategy-schema/src/index.ts"),
      "@girnt/quant-engine": path.resolve(__dirname, "./packages/quant-engine/src/index.ts"),
      "@girnt/sdk": path.resolve(__dirname, "./packages/sdk/src/index.ts"),
    },
  },
  build: {
    outDir: "dist/client",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
