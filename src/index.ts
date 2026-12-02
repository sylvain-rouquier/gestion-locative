// Gestion locative des colocations (Cloudflare Worker) : MCP protégé par OAuth 2.1 (enregistrement dynamique des
// clients, un seul utilisateur, Sylvain, qui se connecte avec la phrase secrète 1Password « Gestion locative MCP login »),
// et liens signés vers les PDF. README.md.
import OAuthProvider, { AuthorizationError, CimdFetchError, type ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { agentAutorise, outilsAgent, sameSecret } from "./agent.js";
import { Coffre, CoffreError, type TypeFichier, type SourceFichier } from "./coffre.js";
import { lancerCycle } from "./cycle.js";
import { trouverBail } from "./domain/recherche.js";
import { MetierError } from "./domain/calcul.js";
import { signaturesDe } from "./signature.js";
import { signatureRoute } from "./signature-web.js";
import { Store } from "./store.js";
import { lienValide } from "./mcp/liens.js";
import { handleMcpHttp } from "./mcp/protocol.js";
import { INSTRUCTIONS, TOOLS } from "./mcp/tools.js";
import type { Env } from "./store.js";

const SCOPES = ["gestion"];
const MAX_FAILURES = 5;

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(d: ConsentDescription, handle: string, error?: string): string {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gestion locative — connexion</title>
<style>
:root{color-scheme:light dark;--bg:#f6f5f2;--fg:#1d1c1a;--muted:#6b6862;--card:#fff;--line:#dedbd4;--accent:#1f5f4a;--err:#a3261c}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#eceae5;--muted:#a19d95;--card:#201f1d;--line:#34322e;--accent:#6cc4a1;--err:#f08a80}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
main{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px;max-width:420px;width:100%;box-sizing:border-box}
h1{font-size:20px;margin:0 0 8px}p{margin:8px 0;color:var(--muted)}strong{color:var(--fg)}
label{display:block;margin:20px 0 6px;font-weight:600}
input{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);font:inherit}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:12px;border-radius:10px;border:1px solid var(--line);font:inherit;cursor:pointer;background:transparent;color:var(--fg)}
button.go{background:var(--accent);border-color:var(--accent);color:var(--bg);font-weight:600}.err{color:var(--err)}.warn{color:var(--err);font-weight:600}
</style>
<main>
<h1>Autoriser ${esc(d.clientName)} ?</h1>
<p>${d.clientDomain ? `Publié par <strong>${esc(d.clientDomain)}</strong>.` : "Cette app s'est enregistrée elle-même : son nom n'est pas vérifié."}
L'accès sera envoyé à <strong>${esc(d.redirectHost)}</strong>.</p>
${d.redirectIsLoopback ? '<p class="warn">L\'accès part vers une app de cet ordinateur : continue seulement si tu viens de lancer la connexion.</p>' : ""}
<p>Elle pourra lire et modifier les baux et les comptes des locataires des colocations, et produire avis d'échéance et quittances. Rien ne sera envoyé ni payé.</p>
<form method="post">
<input type="hidden" name="handle" value="${esc(handle)}">
<label for="p">Phrase secrète</label>
<input id="p" name="passphrase" type="password" autocomplete="current-password" required autofocus>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<div class="row"><button name="decision" value="deny" formnovalidate>Refuser</button><button class="go" name="decision" value="approve">Autoriser</button></div>
</form></main></html>`;
}

const html = (body: string, headers = new Headers(), status = 200) => {
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(body, { status, headers });
};

async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "GET") {
      const req = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(req);
      const consent = await oauth.beginConsent(req);
      return html(page(details, consent.handle), consent.headers);
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const ip = request.headers.get("cf-connecting-ip") ?? "?";
    const failKey = `login-fail:${ip}`;
    const fails = Number((await env.OAUTH_KV.get(failKey)) ?? 0);
    if (fails >= MAX_FAILURES) return html("<p>Trop d'essais : réessaie dans 15 minutes.</p>", new Headers(), 429);
    if (!(await sameSecret(String(form.get("passphrase") ?? ""), env.LOGIN_PASSPHRASE ?? ""))) {
      await env.OAUTH_KV.put(failKey, String(fails + 1), { expirationTtl: 900 });
      return html("<p>Phrase secrète incorrecte. Relance la connexion depuis l'app.</p>", new Headers(), 401);
    }
    const approved = await oauth.approveConsent(request, handle, { scope: SCOPES });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: "sylvain",
      metadata: { at: new Date().toISOString() },
      scope: approved.request.scope,
      props: { user: "sylvain" },
    });
    approved.headers.set("location", redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const msg = error instanceof AuthorizationError ? error.description : "Cette app n'a pas pu être vérifiée.";
      return html(`<p>${esc(msg)}</p>`, new Headers(), 400);
    }
    throw error;
  }
}

/** PDF d'un avis ou d'une quittance, par lien signé (7 jours). */
async function docRoute(url: URL, env: Env): Promise<Response> {
  const id = decodeURIComponent(url.pathname.slice("/docs/".length));
  if (!(await lienValide(env, id, url.searchParams.get("exp"), url.searchParams.get("sig"), Math.floor(Date.now() / 1000)))) {
    return new Response("Lien expiré ou invalide.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const row = await env.DB.prepare("SELECT pdf, nom_fichier FROM documents WHERE id = ?").bind(id).first<{ pdf: ArrayBuffer | number[]; nom_fichier: string }>();
  if (!row) return new Response("Document introuvable.", { status: 404 });
  return new Response(new Uint8Array(row.pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${row.nom_fichier}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}

/** Fichier du coffre, par lien signé (7 jours). */
async function fichierRoute(url: URL, env: Env): Promise<Response> {
  const id = decodeURIComponent(url.pathname.slice("/fichiers/".length));
  if (!(await lienValide(env, id, url.searchParams.get("exp"), url.searchParams.get("sig"), Math.floor(Date.now() / 1000), "fichiers"))) {
    return new Response("Lien expiré ou invalide.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const r = await new Coffre(env.COFFRE).lire(id);
  if (!r) return new Response("Document introuvable.", { status: 404 });
  return new Response(r.data, {
    headers: { "content-type": r.fichier.mime, "content-disposition": `inline; filename="${r.fichier.nom_fichier.replace(/[^\w.\- ]/g, "_")}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}

/** Dépôt d'un fichier dans le coffre par un agent telos-os (multipart : fichier, bail ou bien, type…). */
async function depotRoute(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (!(await agentAutorise(request, env.AGENT_TOKEN))) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const form = await request.formData();
    const f = form.get("fichier") as unknown as File | string | null;
    if (!f || typeof f === "string") return Response.json({ error: { code: "BAD_ARG", message: "champ « fichier » manquant" } }, { status: 400 });
    const txt = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : null;
    };
    let bailId: string | null = null;
    let bienId = txt("bien");
    if (txt("bail")) {
      const bail = trouverBail(await new Store(env.DB).baux(), txt("bail")!);
      bailId = bail.id;
      bienId = bail.bien_id;
    }
    const { fichier, deja } = await new Coffre(env.COFFRE).ajouter(
      {
        bail_id: bailId,
        bien_id: bienId,
        type: (txt("type") ?? "autre") as TypeFichier,
        nom_fichier: txt("nom") ?? f.name,
        mime: f.type || undefined,
        data: new Uint8Array(await f.arrayBuffer()),
        date_document: txt("date_document"),
        source: (txt("source") ?? "agent") as SourceFichier,
        source_ref: txt("source_ref"),
        note: txt("note"),
      },
      new Date(),
    );
    return Response.json({ fichier, deja });
  } catch (e) {
    if (e instanceof CoffreError || e instanceof MetierError) return Response.json({ error: { code: e.code, message: e.message } }, { status: 400 });
    console.error("depot", (e as Error).message);
    return Response.json({ error: { code: "INTERNE", message: "erreur interne" } }, { status: 500 });
  }
}

const mcpHandler = {
  fetch: (request: Request, env: Env) => handleMcpHttp(request, TOOLS, { env, origin: new URL(request.url).origin, now: () => new Date() }, INSTRUCTIONS),
};

/** MCP des agents telos-os (src/agent.ts) : jeton porteur fixe au lieu d'OAuth. */
async function agentRoute(request: Request, env: Env, outils: typeof TOOLS): Promise<Response> {
  if (!(await agentAutorise(request, env.AGENT_TOKEN))) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  return handleMcpHttp(request, outils, { env, origin: new URL(request.url).origin, now: () => new Date() }, INSTRUCTIONS);
}

const defaultHandler = {
  fetch: (request: Request, env: Env) => {
    const url = new URL(request.url);
    if (url.pathname === "/authorize") return authorize(request, env);
    const outils = outilsAgent(url.pathname, TOOLS);
    if (outils) return agentRoute(request, env, outils);
    if (url.pathname.startsWith("/docs/") && request.method === "GET") return docRoute(url, env);
    if (url.pathname.startsWith("/fichiers/") && request.method === "GET") return fichierRoute(url, env);
    if (url.pathname === "/agent/fichiers") return depotRoute(request, env);
    if (url.pathname.startsWith("/signer/")) return signaturesDe(env, url.origin).then((sig) => signatureRoute(request, url, sig));
    if (url.pathname === "/") return new Response("Gestion locative — point d'accès MCP : /mcp\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
    return new Response("not found", { status: 404 });
  },
};

let provider: OAuthProvider<Env> | undefined;

export default {
  /** Cron du matin (wrangler.toml) : le cycle, sans IA. MODE TEST : les mails vont à la boîte immo. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const now = new Date();
    ctx.waitUntil(lancerCycle(env, { today: now.toISOString().slice(0, 10), now: now.toISOString(), essai: false }).then(() => undefined));
  },
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    provider ??= new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: mcpHandler,
      defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      scopesSupported: [...SCOPES, "offline_access"],
      requiredScopes: SCOPES,
      resourceMetadata: { resource: `${new URL(request.url).origin}/mcp`, authorization_servers: [new URL(request.url).origin] },
      clientIdMetadataDocumentEnabled: true,
      accessTokenTTL: 3600,
      refreshTokenTTL: 90 * 86_400,
      refreshTokenIdleTTL: 30 * 86_400,
    });
    return provider.fetch(request, env, ctx);
  },
};
