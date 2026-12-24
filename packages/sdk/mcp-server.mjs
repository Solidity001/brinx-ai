#!/usr/bin/env node
/**
 * Girnt Stdio MCP Adapter
 * Bridges local Model Context Protocol (MCP) JSON-RPC 2.0 stdio hosts
 * (Claude Desktop, Cursor, OpenClaw, custom MCP agents) to a Girnt HTTP endpoint.
 *
 * Environment variables:
 *   GIRNT_API_URL (default: http://localhost:5173)
 *   GIRNT_API_KEY (scoped gk_live_... API key)
 */

import readline from "node:readline";

const baseUrl = (process.env.GIRNT_API_URL || "http://localhost:5173").replace(/\/$/, "");
const apiKey = process.env.GIRNT_API_KEY || "";

const rl = readline.createInterface({
  input: process.stdin,
  terminal: false,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      }) + "\n"
    );
    return;
  }

  try {
    const headers = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify(parsed),
    });

    const json = await res.json();
    process.stdout.write(JSON.stringify(json) + "\n");
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id ?? null,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Upstream Girnt MCP bridge error",
        },
      }) + "\n"
    );
  }
});
