import { createWorkerApp } from "./app";
import { ComputeOrchestrator } from "./compute/orchestrator";
import {
  buildAtomFeedXml,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSecurityTxt,
  buildSitemapXml,
} from "./discovery";
import { buildOpenApiSpec } from "./openapi";
import { getRepository } from "./services/repository";
import type { QueueMessageBody, WorkerEnv } from "./types";

const app = createWorkerApp();

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface MessageBatchLike<T> {
  messages: Array<{
    id: string;
    body: T;
    ack(): void;
    retry(): void;
  }>;
}

export async function processComputeQueueBatch(
  batch: MessageBatchLike<QueueMessageBody>,
  env: WorkerEnv
): Promise<void> {
  const repo = getRepository(env);
  const orchestrator = new ComputeOrchestrator(env, repo);

  for (const msg of batch.messages) {
    try {
      if (msg.body?.jobId) {
        await orchestrator.processQueuedJob(msg.body.jobId);
      }
      msg.ack();
    } catch {
      /* Do not blindly retry ambiguous external GPU jobs; ack after recording state */
      msg.ack();
    }
  }
}

function discoveryResponse(body: string, contentType: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContextLike
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx as never);
    }

    if (request.method === "GET" || request.method === "HEAD") {
      const origin = "https://brinx.lol";
      if (pathname === "/feed.xml" || pathname === "/atom.xml") {
        return discoveryResponse(
          buildAtomFeedXml(origin),
          "application/atom+xml; charset=utf-8"
        );
      }
      if (pathname === "/openapi.json") {
        return discoveryResponse(
          JSON.stringify(buildOpenApiSpec(origin), null, 2),
          "application/json; charset=utf-8"
        );
      }
      if (pathname === "/llms.txt") {
        return discoveryResponse(
          buildLlmsTxt(origin, env.TOKEN_CA),
          "text/plain; charset=utf-8"
        );
      }
      if (pathname === "/robots.txt") {
        return discoveryResponse(buildRobotsTxt(origin), "text/plain; charset=utf-8");
      }
      if (pathname === "/sitemap.xml") {
        return discoveryResponse(
          buildSitemapXml(origin),
          "application/xml; charset=utf-8"
        );
      }
      if (pathname === "/.well-known/security.txt" || pathname === "/security.txt") {
        return discoveryResponse(buildSecurityTxt(origin), "text/plain; charset=utf-8");
      }
    }

    if (env.ASSETS) {
      if (
        (request.method === "GET" || request.method === "HEAD") &&
        (pathname === "/changelog" || pathname === "/changelog/")
      ) {
        const clRes = await env.ASSETS.fetch(
          new Request(new URL("/changelog.html", request.url), request)
        );
        if (clRes.status === 200) return clRes;
      }

      if (
        (request.method === "GET" || request.method === "HEAD") &&
        (pathname === "/token" || pathname === "/token/")
      ) {
        const tkRes = await env.ASSETS.fetch(
          new Request(new URL("/token.html", request.url), request)
        );
        if (tkRes.status === 200) return tkRes;
      }

      if (
        (request.method === "GET" || request.method === "HEAD") &&
        (pathname === "/marketplace" || pathname === "/marketplace/")
      ) {
        const mpRes = await env.ASSETS.fetch(
          new Request(new URL("/marketplace.html", request.url), request)
        );
        if (mpRes.status === 200) return mpRes;
      }

      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        return assetRes;
      }
      const hasExtension = /\.[a-z0-9]{1,8}$/i.test(pathname);
      if (!hasExtension && (request.method === "GET" || request.method === "HEAD")) {
        return env.ASSETS.fetch(new Request(new URL("/index.html", request.url), request));
      }
      return assetRes;
    }

    return new Response("Girnt Edge Worker Active", { status: 200 });
  },

  async queue(batch: MessageBatchLike<QueueMessageBody>, env: WorkerEnv): Promise<void> {
    await processComputeQueueBatch(batch, env);
  },

  async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
    const repo = getRepository(env);
    await repo.expireStaleQuotes();
  },
};
