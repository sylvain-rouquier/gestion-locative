// Accès à D1 : lecture des baux et des comptes, écritures journalisées.
import type { EnvoiFait } from "./domain/cycle.js";
import type { BailleurComplet, FicheBien } from "./domain/bail-texte.js";
import type { Assurance, Bail, Bailleur, Bien, Ecriture, Garant, Statut, TypeEcriture } from "./domain/types.js";

export interface Env {
  DB: D1Database;
  /** Coffre des documents des locataires (LIFE-226), base D1 à part. */
  COFFRE: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: import("@cloudflare/workers-oauth-provider").OAuthHelpers;
  LOGIN_PASSPHRASE?: string;
  /** Jeton des agents telos-os (src/agent.ts, /agent/mcp). */
  AGENT_TOKEN?: string;
  /** Clé HMAC des liens de téléchargement des PDF. */
  DOC_LINK_SECRET?: string;
  /** Cycle (phase 3) : envoi des mails de test depuis la boîte immo, lecture des virements Qonto. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN_IMMO?: string;
  QONTO_KEYS?: string;
  /** Lecture directe des comptes par Enable Banking (LIFE-227). */
  ENABLE_BANKING_APP_ID?: string;
  ENABLE_BANKING_KEY?: string;
}

export interface CompteBancaire {
  bien_id: string;
  banque: string;
  account_uid: string;
  iban_fin: string | null;
  valide_jusqu_au: string | null;
  cycle_depuis: string | null;
  derniere_lecture: string | null;
  derniere_erreur: string | null;
  maj_le: string;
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
    naissance_lieu: (r.naissance_lieu as string) ?? null,
    adresse_precedente: (r.adresse_precedente as string) ?? null,
    dernier_loyer: r.dernier_loyer == null ? null : Number(r.dernier_loyer),
    dernier_loyer_le: (r.dernier_loyer_le as string) ?? null,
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

  /** Bailleur avec sa naissance (mention du bail). */
  async bailleurComplet(): Promise<BailleurComplet> {
    const r = await this.db.prepare("SELECT * FROM bailleur WHERE id = 1").first<BailleurComplet>();
    if (!r) throw new Error("bailleur absent de la base");
    return { ...r, naissance: r.naissance ?? null, naissance_lieu: r.naissance_lieu ?? null };
  }

  async majBailleur(champs: { naissance?: string | null; naissance_lieu?: string | null }): Promise<void> {
    const cols = Object.keys(champs).filter((k) => k === "naissance" || k === "naissance_lieu");
    if (!cols.length) return;
    await this.db.prepare(`UPDATE bailleur SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = 1`).bind(...cols.map((c) => champs[c as keyof typeof champs] ?? null)).run();
  }

  async fiche(bienId: string): Promise<FicheBien | null> {
    const r = await this.db.prepare("SELECT fiche FROM biens WHERE id = ?").bind(bienId).first<{ fiche: string | null }>();
    return r?.fiche ? (JSON.parse(r.fiche) as FicheBien) : null;
  }

  async majFiche(bienId: string, fiche: FicheBien): Promise<void> {
    await this.db.prepare("UPDATE biens SET fiche = ? WHERE id = ?").bind(JSON.stringify(fiche), bienId).run();
  }

  async surfaces(bienId: string): Promise<Record<number, number | null>> {
    const { results } = await this.db.prepare("SELECT numero, surface FROM chambres WHERE bien_id = ? ORDER BY numero").bind(bienId).all<{ numero: number; surface: number | null }>();
    return Object.fromEntries(results.map((r) => [Number(r.numero), r.surface == null ? null : Number(r.surface)]));
  }

  async majSurface(bienId: string, numero: number, surface: number): Promise<void> {
    await this.db.prepare("UPDATE chambres SET surface = ? WHERE bien_id = ? AND numero = ?").bind(surface, bienId, numero).run();
  }

  async chambres(bienId: string): Promise<number[]> {
    const { results } = await this.db.prepare("SELECT numero FROM chambres WHERE bien_id = ? ORDER BY numero").bind(bienId).all<{ numero: number }>();
    return results.map((r) => Number(r.numero));
  }

  /**
   * Nouveau bail, avec l'appel du dépôt de garantie à la date d'entrée (comme Qalimo) et les appels donnés (ceux du mois
   * d'entrée, LIFE-245), en une seule transaction.
   */
  async creerBail(b: Bail, now: string, appels: Ecriture[] = []): Promise<void> {
    const ins = this.db
      .prepare(
        `INSERT INTO baux (id, bien_id, chambre, statut, prenom, nom, naissance, email, telephone, debut, fin, duree_mois, signature, type, loyer_hc, charges,
          type_charges, depot, jour_echeance, irl_trimestre, irl_valeur, garant, assurance, preavis, qalimo_tenant_id, notes, maj_le,
          naissance_lieu, adresse_precedente, dernier_loyer, dernier_loyer_le)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(b.id, b.bien_id, b.chambre, b.statut, b.prenom, b.nom, b.naissance, b.email, b.telephone, b.debut, b.fin, b.duree_mois, b.signature, b.type, b.loyer_hc, b.charges,
        b.type_charges, b.depot, b.jour_echeance, b.irl_trimestre, b.irl_valeur, b.garant ? JSON.stringify(b.garant) : null, b.assurance ? JSON.stringify(b.assurance) : null,
        Number(b.preavis), b.qalimo_tenant_id, JSON.stringify(b.notes), now,
        b.naissance_lieu ?? null, b.adresse_precedente ?? null, b.dernier_loyer ?? null, b.dernier_loyer_le ?? null);
    const stmts = [ins];
    if (b.depot > 0) {
      stmts.push(
        this.db
          .prepare("INSERT INTO ecritures (bail_id, date, type, montant, libelle, periode, source, source_id, cree_le) VALUES (?, ?, 'appel_dg', ?, 'Dépôt de garantie', NULL, 'agent', NULL, ?)")
          .bind(b.id, b.debut, -b.depot, now),
      );
    }
    for (const e of appels) {
      stmts.push(
        this.db
          .prepare("INSERT INTO ecritures (bail_id, date, type, montant, libelle, periode, source, source_id, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(e.bail_id, e.date, e.type, e.montant, e.libelle, e.periode, e.source, e.source_id, now),
      );
    }
    await this.db.batch(stmts);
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

  async envois(): Promise<EnvoiFait[]> {
    const { results } = await this.db.prepare("SELECT bail_id, type, mois, palier, cree_le FROM envois WHERE statut != 'echec'").all<EnvoiFait>();
    return results;
  }

  async enregistrerEnvoi(e: { bail_id: string; type: string; mois: string; palier: number; destinataire: string; pour: string | null; sujet: string; document_id: string | null; gmail_id: string | null; statut: "envoye" | "signale" }, now: string) {
    await this.db
      .prepare("INSERT INTO envois (bail_id, type, mois, palier, destinataire, pour, sujet, document_id, gmail_id, statut, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(e.bail_id, e.type, e.mois, e.palier, e.destinataire, e.pour, e.sujet, e.document_id, e.gmail_id, e.statut, now)
      .run();
  }

  async derniersEnvois(limite: number) {
    const { results } = await this.db.prepare("SELECT bail_id, type, mois, palier, pour, sujet, statut, cree_le FROM envois ORDER BY id DESC LIMIT ?").bind(limite).all();
    return results;
  }

  async qontoVus(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const { results } = await this.db.prepare(`SELECT id FROM qonto_vus WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string }>();
    return new Set(results.map((r) => r.id));
  }

  async noterQonto(v: { id: string; bien_id: string; date: string; montant: number; libelle: string; statut: string; bail_id: string | null; ecriture_id: number | null; motif: string | null }, now: string) {
    await this.db
      .prepare("INSERT OR IGNORE INTO qonto_vus (id, bien_id, date, montant, libelle, statut, bail_id, ecriture_id, motif, vu_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(v.id, v.bien_id, v.date, v.montant, v.libelle, v.statut, v.bail_id, v.ecriture_id, v.motif, now)
      .run();
  }

  async qontoAAffecter() {
    const { results } = await this.db.prepare("SELECT id, bien_id, date, montant, libelle, motif FROM qonto_vus WHERE statut = 'a_affecter' ORDER BY date").all();
    return results;
  }

  async affecterQonto(id: string, bailId: string, ecritureId: number) {
    await this.db.prepare("UPDATE qonto_vus SET statut = 'affecte', bail_id = ?, ecriture_id = ? WHERE id = ? AND statut = 'a_affecter'").bind(bailId, ecritureId, id).run();
  }

  async qontoVu(id: string) {
    return this.db.prepare("SELECT * FROM qonto_vus WHERE id = ?").bind(id).first<{ id: string; bien_id: string; date: string; montant: number; libelle: string; statut: string }>();
  }

  async comptesBancaires(): Promise<CompteBancaire[]> {
    const { results } = await this.db.prepare("SELECT * FROM comptes_bancaires ORDER BY bien_id").all<CompteBancaire>();
    return results;
  }

  async lierCompte(c: { bien_id: string; banque: string; account_uid: string; iban_fin: string | null; valide_jusqu_au: string | null; cycle_depuis: string | null }, now: string) {
    await this.db
      .prepare(
        `INSERT INTO comptes_bancaires (bien_id, banque, account_uid, iban_fin, valide_jusqu_au, cycle_depuis, maj_le) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(bien_id) DO UPDATE SET banque = excluded.banque, account_uid = excluded.account_uid, iban_fin = excluded.iban_fin,
           valide_jusqu_au = excluded.valide_jusqu_au, cycle_depuis = excluded.cycle_depuis, derniere_erreur = NULL, maj_le = excluded.maj_le`,
      )
      .bind(c.bien_id, c.banque, c.account_uid, c.iban_fin, c.valide_jusqu_au, c.cycle_depuis, now)
      .run();
  }

  async noterLectureCompte(bienId: string, erreur: string | null, now: string) {
    await this.db
      .prepare(erreur ? "UPDATE comptes_bancaires SET derniere_erreur = ? WHERE bien_id = ?" : "UPDATE comptes_bancaires SET derniere_erreur = ?, derniere_lecture = ? WHERE bien_id = ?")
      .bind(...(erreur ? [erreur, bienId] : [null, now, bienId]))
      .run();
  }

  async journal(action: string, cible: string, details: unknown, now: string) {
    await this.db.prepare("INSERT INTO journal (at, action, cible, details) VALUES (?, ?, ?, ?)").bind(now, action, cible, JSON.stringify(details)).run();
  }
}
