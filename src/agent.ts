// Accès des agents de telos-os (CLI `./telos locatif`, connecteur Telos), sans OAuth : jeton porteur fixe, rangé dans
// 1Password (« gestion-locative-agent-token ») et posé comme secret du Worker AGENT_TOKEN par scripts/deploy.sh.
//   POST /agent/mcp          tous les outils (CLI de l'agent, sessions et routines telos-os)
//   POST /agent/mcp/lecture  les outils en lecture seule (connecteur Telos, qui ne fait que lire) — LIFE-216
import type { Tool } from "./mcp/protocol.js";

export const AGENT_PATHS = { complet: "/agent/mcp", lecture: "/agent/mcp/lecture" } as const;

/** Comparaison en temps constant de deux secrets (empreintes SHA-256). Un secret vide n'est jamais valide. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const h = async (x: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0 && a.length > 0 && b.length > 0;
}

/** Outils servis sur un chemin agent, ou null si le chemin n'en est pas un. */
export function outilsAgent<C>(pathname: string, tools: Tool<C>[]): Tool<C>[] | null {
  if (pathname === AGENT_PATHS.complet) return tools;
  if (pathname === AGENT_PATHS.lecture) return tools.filter((t) => t.readOnly);
  return null;
}

/** Vérifie l'en-tête `Authorization: Bearer <jeton>` contre AGENT_TOKEN. Pas de jeton configuré : tout est refusé. */
export async function agentAutorise(request: Request, token: string | undefined): Promise<boolean> {
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "");
  return !!m && !!token && (await sameSecret(m[1]!.trim(), token));
}
