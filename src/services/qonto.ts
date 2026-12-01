// Lecture seule des virements entrants des comptes des colocations, via Qonto (chaque org voit sa banque externe).
export interface QontoEnv {
  /** JSON { "ancely": "login:clé", "causses": "…", "amouroux": "…" } */
  QONTO_KEYS?: string;
}
export interface Credit {
  id: string;
  date: string;
  montant: number; // centimes
  libelle: string;
}

const API = "https://thirdparty.qonto.com/v2";

export async function creditsDepuis(env: QontoEnv, bien: string, depuis: string): Promise<Credit[]> {
  const cles = JSON.parse(env.QONTO_KEYS ?? "{}") as Record<string, string>;
  const auth = cles[bien];
  if (!auth) throw new Error(`pas de clé Qonto pour ${bien}`);
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { authorization: auth, accept: "application/json" } });
    if (!res.ok) throw new Error(`Qonto ${bien} : HTTP ${res.status}`);
    return res.json() as Promise<any>;
  };
  const org = await get(`${API}/organization?include_external_accounts=true`);
  const out: Credit[] = [];
  for (const compte of org.organization.bank_accounts as { id: string }[]) {
    let page: number | null = 1;
    while (page !== null) {
      const qs = new URLSearchParams({ bank_account_id: compte.id, side: "credit", per_page: "100", current_page: String(page), settled_at_from: `${depuis}T00:00:00.000Z` });
      qs.append("status[]", "completed");
      const r = await get(`${API}/transactions?${qs}`);
      for (const t of r.transactions as any[]) {
        out.push({ id: String(t.id), date: String(t.settled_at ?? t.emitted_at).slice(0, 10), montant: Math.round(Number(t.amount) * 100), libelle: String(t.label ?? t.reference ?? "") });
      }
      page = r.meta.next_page;
    }
  }
  return out;
}
