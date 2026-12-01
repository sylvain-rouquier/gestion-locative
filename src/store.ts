// Accès à D1 : lecture des baux et des comptes, écritures journalisées.
import type { Assurance, Bail, Bailleur, Bien, Ecriture, Garant, Statut, TypeEcriture } from "./domain/types.js";

export interface Env {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: import("@cloudflare/workers-oauth-provider").OAuthHelpers;
  LOGIN_PASSPHRASE?: string;
  /** Clé HMAC des liens de téléchargement des PDF. */
  DOC_LINK_SECRET?: string;
}

type Row = Record<string, unknown>;
const json = <T>(v: unknown, d: T): T => (typeof v === "string" && v ? (JSON.parse(v) as T) : d);

export function bailFromRow(r: Row): Bail {
  return {
    id: String(r.id),
    bien_id: String(r.bien_id),
    chambre: Number(r.chambre),
    statut: r.statut as Statut,
    prenom: String(r.prenom),
    nom: String(r.nom),
    naissance: (r.naissance as string) ?? null,
    email: (r.email as string) ?? null,
    telephone: (r.telephone as string) ?? null,
    debut: String(r.debut),
    fin: String(r.fin),
    duree_mois: Number(r.duree_mois),
    signature: (r.signature as string) ?? null,
    type: r.type as Bail["type"],
    loyer_hc: Number(r.loyer_hc),
    charges: Number(r.charges),
    type_charges: r.type_charges as Bail["type_charges"],
    depot: Number(r.depot),
    jour_echeance: Number(r.jour_echeance),
    irl_trimestre: (r.irl_trimestre as string) ?? null,
    irl_valeur: r.irl_valeur == null ? null : Number(r.irl_valeur),
    garant: json<Garant | null>(r.garant, null),
    assurance: json<Assurance | null>(r.assurance, null),
    preavis: Boolean(r.preavis),
    qalimo_tenant_id: r.qalimo_tenant_id == null ? null : Number(r.qalimo_tenant_id),
    notes: json<string[]>(r.notes, []),
  };
}

const ecritureFromRow = (r: Row): Ecriture => ({
  id: Number(r.id),
  bail_id: String(r.bail_id),
  date: String(r.date),
  type: r.type as TypeEcriture,
  montant: Number(r.montant),
  libelle: (r.libelle as string) ?? null,
  periode: (r.periode as string) ?? null,
  source: r.source as Ecriture["source"],
  source_id: (r.source_id as string) ?? null,
});

export class Store {
  constructor(private readonly db: D1Database) {}

  async bailleur(): Promise<Bailleur> {
    const r = await this.db.prepare("SELECT * FROM bailleur WHERE id = 1").first<Bailleur>();
    if (!r) throw new Error("bailleur absent de la base");
    return r;
  }

  async bien(id: string): Promise<Bien> {
    const r = await this.db.prepare("SELECT * FROM biens WHERE id = ?").bind(id).first<Bien>();
    if (!r) throw new Error(`bien inconnu : ${id}`);
    return r;
  }

  async baux(): Promise<Bail[]> {
    const { results } = await this.db.prepare("SELECT * FROM baux ORDER BY bien_id, chambre, debut").all<Row>();
    return results.map(bailFromRow);
  }

  async ecritures(bailId: string): Promise<Ecriture[]> {
    const { results } = await this.db.prepare("SELECT * FROM ecritures WHERE bail_id = ? ORDER BY date, id").bind(bailId).all<Row>();
    return results.map(ecritureFromRow);
  }

  async ajouterEcritures(list: Ecriture[], now: string): Promise<number[]> {
    if (list.length === 0) return [];
    const stmts = list.map((e) =>
      this.db
        .prepare("INSERT INTO ecritures (bail_id, date, type, montant, libelle, periode, source, source_id, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
        .bind(e.bail_id, e.date, e.type, e.montant, e.libelle, e.periode, e.source, e.source_id, now),
    );
    const res = await this.db.batch<{ id: number }>(stmts);
    return res.map((r) => r.results[0]!.id);
  }

  async majBail(id: string, champs: Record<string, unknown>, now: string): Promise<void> {
    const cols = Object.keys(champs);
    const sets = cols.map((c) => `${c} = ?`).join(", ");
    const vals = cols.map((c) => {
      const v = champs[c];
      return v !== null && typeof v === "object" ? JSON.stringify(v) : typeof v === "boolean" ? Number(v) : v;
    });
    await this.db.prepare(`UPDATE baux SET ${sets}, maj_le = ? WHERE id = ?`).bind(...vals, now, id).run();
  }

  async enregistrerDocument(d: { id: string; bail_id: string; type: "avis" | "quittance"; mois: string; nom_fichier: string; montant: number; contenu: unknown; pdf: Uint8Array }, now: string) {
    await this.db
      .prepare("INSERT OR REPLACE INTO documents (id, bail_id, type, mois, nom_fichier, montant, contenu, pdf, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(d.id, d.bail_id, d.type, d.mois, d.nom_fichier, d.montant, JSON.stringify(d.contenu), d.pdf, now)
      .run();
  }

  async documents(bailId: string) {
    const { results } = await this.db.prepare("SELECT id, type, mois, nom_fichier, montant, cree_le FROM documents WHERE bail_id = ? ORDER BY mois DESC, type").bind(bailId).all();
    return results;
  }

  async journal(action: string, cible: string, details: unknown, now: string) {
    await this.db.prepare("INSERT INTO journal (at, action, cible, details) VALUES (?, ?, ?, ?)").bind(now, action, cible, JSON.stringify(details)).run();
  }
}
