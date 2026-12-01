// Liens signés (HMAC-SHA256, 7 jours) vers les PDF rangés dans D1 : ouvrables sans session, inutilisables une fois expirés.
const VALIDITE_S = 7 * 86_400;

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function secretDe(env: { DOC_LINK_SECRET?: string }): string {
  if (!env.DOC_LINK_SECRET) throw new Error("DOC_LINK_SECRET manquant");
  return env.DOC_LINK_SECRET;
}

export async function lienSigne(ctx: { env: { DOC_LINK_SECRET?: string }; origin: string; now: () => Date }, documentId: string): Promise<string> {
  const exp = Math.floor(ctx.now().getTime() / 1000) + VALIDITE_S;
  const sig = await hmac(secretDe(ctx.env), `${documentId}.${exp}`);
  return `${ctx.origin}/docs/${encodeURIComponent(documentId)}?exp=${exp}&sig=${sig}`;
}

export async function lienValide(env: { DOC_LINK_SECRET?: string }, documentId: string, exp: string | null, sig: string | null, nowS: number): Promise<boolean> {
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < nowS) return false;
  const attendu = await hmac(secretDe(env), `${documentId}.${exp}`);
  if (attendu.length !== sig.length) return false;
  let d = 0;
  for (let i = 0; i < attendu.length; i++) d |= attendu.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}
