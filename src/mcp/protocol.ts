// Serveur MCP minimal (JSON-RPC 2.0 sur Streamable HTTP, réponses JSON, sans état) : initialize, ping, tools/list,
// tools/call. Repris du connecteur Telos (telos-os/relay/mcp/src/mcp.ts).

export const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];

export type JsonSchema = Record<string, unknown>;

export interface Tool<Ctx> {
  name: string;
  title?: string;
  description: string;
  inputSchema: JsonSchema;
  /** Lecture seule : aucune écriture nulle part (annotation MCP readOnlyHint). */
  readOnly: boolean;
  run(args: Record<string, unknown>, ctx: Ctx): Promise<unknown>;
}

/** Erreur montrée au modèle telle quelle (message utile, jamais de secret). */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const SERVER_INFO = { name: "gestion-locative", title: "Gestion locative", version: "0.1.0" };

function rpcError(id: RpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

/** Vérifie les champs requis et les types simples du schéma d'entrée (string, number, integer, boolean, enum). */
export function checkArgs(schema: JsonSchema, args: Record<string, unknown>): string | null {
  const props = (schema.properties ?? {}) as Record<string, { type?: string; enum?: unknown[] }>;
  for (const req of (schema.required ?? []) as string[]) {
    if (args[req] === undefined || args[req] === null || args[req] === "") return `paramètre manquant : ${req}`;
  }
  for (const [k, v] of Object.entries(args)) {
    const p = props[k];
    if (!p) return `paramètre inconnu : ${k}`;
    if (v === undefined || v === null) continue;
    const t = p.type;
    const ok =
      t === undefined ||
      (t === "string" && typeof v === "string") ||
      (t === "boolean" && typeof v === "boolean") ||
      (t === "number" && typeof v === "number" && Number.isFinite(v)) ||
      (t === "integer" && Number.isInteger(v)) ||
      (t === "array" && Array.isArray(v)) ||
      (t === "object" && typeof v === "object" && !Array.isArray(v));
    if (!ok) return `paramètre ${k} : ${t} attendu`;
    if (p.enum && !p.enum.includes(v)) return `paramètre ${k} : une des valeurs ${p.enum.join(", ")}`;
  }
  return null;
}

async function handleOne<Ctx>(req: RpcRequest, tools: Tool<Ctx>[], ctx: Ctx, instructions: string) {
  const isNotification = req.id === undefined;
  switch (req.method) {
    case "initialize": {
      const asked = String(req.params?.protocolVersion ?? "");
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0];
      return { jsonrpc: "2.0", id: req.id, result: { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions } };
    }
    case "ping":
      return { jsonrpc: "2.0", id: req.id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          tools: tools.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: true },
          })),
        },
      };
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const tool = tools.find((t) => t.name === name);
      if (!tool) return rpcError(req.id, -32602, `outil inconnu : ${name}`);
      const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
      const bad = checkArgs(tool.inputSchema, args);
      if (bad) return { jsonrpc: "2.0", id: req.id, result: { isError: true, content: [{ type: "text", text: bad }] } };
      try {
        const out = await tool.run(args, ctx);
        const text = typeof out === "string" ? out : JSON.stringify(out, null, 1);
        return { jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text }] } };
      } catch (err) {
        const msg = err instanceof ToolError ? `${err.code} : ${err.message}` : `erreur interne (${(err as Error).name})`;
        if (!(err instanceof ToolError)) console.error("outil", name, (err as Error).message);
        return { jsonrpc: "2.0", id: req.id, result: { isError: true, content: [{ type: "text", text: msg }] } };
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized, notifications/cancelled…
      return rpcError(req.id, -32601, `méthode inconnue : ${req.method}`);
  }
}

/** Point d'entrée HTTP de /mcp (le jeton OAuth est déjà vérifié par l'appelant). */
export async function handleMcpHttp<Ctx>(request: Request, tools: Tool<Ctx>[], ctx: Ctx, instructions: string): Promise<Response> {
  if (request.method === "GET") return new Response(null, { status: 405, headers: { allow: "POST, DELETE" } }); // pas de flux SSE
  if (request.method === "DELETE") return new Response(null, { status: 204 }); // pas de session à fermer
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "JSON invalide"), { status: 400 });
  }
  const batch = Array.isArray(body);
  const reqs = (batch ? body : [body]) as RpcRequest[];
  const results = (await Promise.all(reqs.map((r) => handleOne(r, tools, ctx, instructions)))).filter((r) => r !== null);
  if (results.length === 0) return new Response(null, { status: 202 });
  return Response.json(batch ? results : results[0]);
}
