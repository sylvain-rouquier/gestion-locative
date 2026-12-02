// Envoi de mails depuis la boîte immo de Sylvain (API Gmail, jeton de rafraîchissement dans les secrets du Worker).
//
// MODE TEST tant que Sylvain n'a pas écrit la décision de mise en service (LIFE-211) : tout part à la boîte immo
// elle-même, jamais à un locataire. L'adresse du locataire n'apparaît que dans le sujet et le corps, pour vérifier.
// Seule exception, décidée par Sylvain le 2026-12-02 : la signature électronique (liens, codes, exemplaires signés)
// part au vrai signataire par `envoyerSignature`. Rien d'autre ne l'utilise (avis, quittances, relances restent en test).
export const BOITE_IMMO = "sylvain.rouquier.immo@gmail.com";

export interface GmailEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN_IMMO?: string;
}

let cache: { token: string; until: number } | undefined;
async function jeton(env: GmailEnv): Promise<string> {
  if (cache && cache.until > Date.now()) return cache.token;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN_IMMO) throw new Error("accès Gmail immo non configuré");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN_IMMO, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw new Error(`jeton Google refusé (${res.status})`);
  const r = (await res.json()) as { access_token: string; expires_in: number };
  cache = { token: r.access_token, until: Date.now() + (r.expires_in - 120) * 1000 };
  return r.access_token;
}

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const utf8b64 = (s: string) => b64(new TextEncoder().encode(s));
const enTete = (s: string) => `=?UTF-8?B?${utf8b64(s)}?=`;
const lignes = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");

/** Message MIME (texte + PDF joint éventuel). Exporté pour les tests. */
export function mime(o: { a: string; sujet: string; texte: string; pj?: { nom: string; pdf: Uint8Array } }): string {
  const sep = `gl-${crypto.randomUUID()}`;
  const head = [`From: Sylvain Rouquier <${BOITE_IMMO}>`, `To: ${o.a}`, `Subject: ${enTete(o.sujet)}`, "MIME-Version: 1.0"];
  const corps = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", lignes(utf8b64(o.texte))].join("\r\n");
  if (!o.pj) return [...head, corps].join("\r\n");
  return [
    ...head,
    `Content-Type: multipart/mixed; boundary="${sep}"`,
    "",
    `--${sep}`,
    corps,
    `--${sep}`,
    `Content-Type: application/pdf; name="${o.pj.nom}"`,
    `Content-Disposition: attachment; filename="${o.pj.nom}"`,
    "Content-Transfer-Encoding: base64",
    "",
    lignes(b64(o.pj.pdf)),
    `--${sep}--`,
    "",
  ].join("\r\n");
}

/** Mail de test : toujours vers la boîte immo. `pour` = l'adresse du locataire, montrée dans le sujet et le corps. */
export async function envoyerTest(env: GmailEnv, o: { pour: string | null; sujet: string; texte: string; pj?: { nom: string; pdf: Uint8Array } }): Promise<string> {
  const sujet = `[TEST → ${o.pour ?? "Sylvain"}] ${o.sujet}`;
  const texte = `MODE TEST : ce mail aurait été envoyé à ${o.pour ?? "toi"}. Rien n'est parti au locataire.\n\n──────────\n\n${o.texte}`;
  return envoyerBrut(env, mime({ a: BOITE_IMMO, sujet, texte, pj: o.pj }));
}

/** Signature électronique seulement (décision du 2026-12-02) : vers le signataire ; copie dans les envoyés de la boîte immo. */
export async function envoyerSignature(env: GmailEnv, o: { pour: string; sujet: string; texte: string; pj?: { nom: string; pdf: Uint8Array } }): Promise<string> {
  if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(o.pour)) throw new Error(`adresse invalide : ${o.pour}`);
  return envoyerBrut(env, mime({ a: o.pour, sujet: o.sujet, texte: o.texte, pj: o.pj }));
}

async function envoyerBrut(env: GmailEnv, raw: string): Promise<string> {
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${await jeton(env)}`, "content-type": "application/json" },
    body: JSON.stringify({ raw: utf8b64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }),
  });
  if (!res.ok) throw new Error(`Gmail a refusé l'envoi (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}
