// Lecture seule des comptes des colocations par Enable Banking (LIFE-227) : agrégateur PSD2 gratuit pour ses propres
// comptes, déjà utilisé par telos-os (./telos banque). Application et clé : 1Password « Enable Banking APi »,
// posées en secrets du Worker par scripts/deploy.sh. Les accords (sessions) se donnent dans la banque, depuis telos-os.
import type { Credit } from "./qonto.js";

export interface EnableBankingEnv {
  ENABLE_BANKING_APP_ID?: string;
  /** Clé privée RSA de l'application, PEM PKCS#8 (« BEGIN PRIVATE KEY »). */
  ENABLE_BANKING_KEY?: string;
}

const API = "https://api.enablebanking.com";

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64json = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));

function pemVersDer(pem: string): Uint8Array {
  if (/BEGIN RSA PRIVATE KEY/.test(pem)) throw new Error("clé Enable Banking au format PKCS#1 : attendu PKCS#8 (BEGIN PRIVATE KEY)");
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** JWT RS256 de l'application (kid = identifiant), valable une heure. */
export async function jwtEnableBanking(appId: string, pem: string, maintenant = Math.floor(Date.now() / 1000)): Promise<string> {
  const cle = await crypto.subtle.importKey("pkcs8", pemVersDer(pem) as Uint8Array<ArrayBuffer>, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const corps = `${b64json({ typ: "JWT", alg: "RS256", kid: appId })}.${b64json({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: maintenant, exp: maintenant + 3600 })}`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cle, new TextEncoder().encode(corps)));
  return `${corps}.${b64url(sig)}`;
}

/** Opération Enable Banking → crédit au format du cycle ; null pour un débit, une opération pas encore comptabilisée ou sans id. */
export function creditDe(t: Record<string, any>): Credit | null {
  if (t.credit_debit_indicator !== "CRDT") return null;
  if (t.status && t.status !== "BOOK") return null;
  const ref = t.entry_reference ?? t.transaction_id;
  const date = t.booking_date ?? t.value_date ?? t.transaction_date;
  if (!ref || !date) return null;
  const remise = Array.isArray(t.remittance_information) ? t.remittance_information.join(" ") : (t.remittance_information ?? "");
  const libelle = [t.debtor?.name, remise].filter(Boolean).join(" — ") || t.bank_transaction_code?.description || "";
  return { id: `eb:${ref}`, date: String(date).slice(0, 10), montant: Math.round(Number(t.transaction_amount?.amount ?? 0) * 100), libelle: String(libelle) };
}

/** Crédits comptabilisés d'un compte depuis une date (pagination par continuation_key). */
export async function creditsBanque(env: EnableBankingEnv, accountUid: string, depuis: string, fetchImpl: typeof fetch = fetch): Promise<Credit[]> {
  if (!env.ENABLE_BANKING_APP_ID || !env.ENABLE_BANKING_KEY) throw new Error("Enable Banking non configuré (secrets ENABLE_BANKING_APP_ID / ENABLE_BANKING_KEY)");
  const jwt = await jwtEnableBanking(env.ENABLE_BANKING_APP_ID, env.ENABLE_BANKING_KEY);
  const out: Credit[] = [];
  let cle: string | null | undefined;
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ date_from: depuis });
    if (cle) q.set("continuation_key", cle);
    const res = await fetchImpl(`${API}/accounts/${encodeURIComponent(accountUid)}/transactions?${q}`, { headers: { authorization: `Bearer ${jwt}`, accept: "application/json" } });
    if (!res.ok) throw new Error(`Enable Banking : HTTP ${res.status}${res.status === 401 || res.status === 403 ? " (accord expiré ou révoqué ?)" : ""}`);
    const r = (await res.json()) as { transactions?: Record<string, any>[]; continuation_key?: string | null };
    for (const t of r.transactions ?? []) {
      const c = creditDe(t);
      if (c) out.push(c);
    }
    cle = r.continuation_key;
    if (!cle) break;
  }
  return out;
}
