// Coffre des documents des locataires (LIFE-226) : base D1 dédiée COFFRE, fichiers découpés en morceaux de 1 Mo.
// Rien n'est supprimé ; un même fichier (même empreinte) n'est rangé qu'une fois par bail.

export const TYPES_FICHIER = [
  "identite", "justificatif", "bail", "bail_signe", "avenant", "edl_entree", "edl_sortie",
  "assurance", "visale", "garant", "quittance", "avis", "conge", "preuve_signature", "autre",
] as const;
export type TypeFichier = (typeof TYPES_FICHIER)[number];
export const SOURCES_FICHIER = ["drive", "qalimo", "agent", "signature", "gestion"] as const;
export type SourceFichier = (typeof SOURCES_FICHIER)[number];

export const TAILLE_MORCEAU = 1024 * 1024;
export const TAILLE_MAX = 50 * 1024 * 1024;
/** Morceaux écrits par batch D1 : au-delà de quelques Mo, un batch distant est refusé (constaté en prod le 2026-12-02). */
export const MORCEAUX_PAR_BATCH = 4;

export interface Fichier {
  id: string;
  bail_id: string | null;
  bien_id: string | null;
  type: TypeFichier;
  nom_fichier: string;
  mime: string;
  taille: number;
  sha256: string;
  morceaux: number;
  date_document: string | null;
  source: SourceFichier;
  source_ref: string | null;
  note: string | null;
  /** Données techniques (JSON) : zones de signature d'un bail généré, empreintes d'une preuve. */
  meta: Record<string, unknown> | null;
  ajoute_le: string;
}

export interface NouveauFichier {
  bail_id: string | null;
  bien_id: string | null;
  type: TypeFichier;
  nom_fichier: string;
  mime?: string;
  data: Uint8Array;
  date_document?: string | null;
  source: SourceFichier;
  source_ref?: string | null;
  note?: string | null;
  meta?: Record<string, unknown> | null;
}

export class CoffreError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Découpe en morceaux de `taille` octets (au moins un morceau, même vide). */
export function decouper(data: Uint8Array, taille = TAILLE_MORCEAU): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += taille) out.push(data.subarray(i, i + taille));
  return out.length ? out : [new Uint8Array(0)];
}

export function recoller(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const MIMES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", webp: "image/webp", txt: "text/plain", zip: "application/zip" };
export const mimeDe = (nom: string) => MIMES[nom.toLowerCase().split(".").pop() ?? ""] ?? "application/octet-stream";

export function verifier(n: NouveauFichier): void {
  if (!TYPES_FICHIER.includes(n.type)) throw new CoffreError("BAD_ARG", `type de document inconnu : ${n.type} (${TYPES_FICHIER.join(", ")})`);
  if (!SOURCES_FICHIER.includes(n.source)) throw new CoffreError("BAD_ARG", `source inconnue : ${n.source}`);
  if (!n.nom_fichier.trim()) throw new CoffreError("BAD_ARG", "nom de fichier vide");
  if (n.data.length === 0) throw new CoffreError("BAD_ARG", "fichier vide");
  if (n.data.length > TAILLE_MAX) throw new CoffreError("TROP_GROS", `fichier de plus de ${TAILLE_MAX / 1024 / 1024} Mo`);
  if (n.date_document && !/^\d{4}-\d{2}-\d{2}$/.test(n.date_document)) throw new CoffreError("BAD_ARG", "date_document : AAAA-MM-JJ");
  if (!n.bail_id && !n.bien_id) throw new CoffreError("BAD_ARG", "document rattaché à un bail ou à un bien");
}

type Row = Record<string, unknown>;
const fichierDe = (r: Row): Fichier => ({
  id: String(r.id),
  bail_id: (r.bail_id as string) ?? null,
  bien_id: (r.bien_id as string) ?? null,
  type: r.type as TypeFichier,
  nom_fichier: String(r.nom_fichier),
  mime: String(r.mime),
  taille: Number(r.taille),
  sha256: String(r.sha256),
  morceaux: Number(r.morceaux),
  date_document: (r.date_document as string) ?? null,
  source: r.source as SourceFichier,
  source_ref: (r.source_ref as string) ?? null,
  note: (r.note as string) ?? null,
  meta: typeof r.meta === "string" && r.meta ? (JSON.parse(r.meta) as Record<string, unknown>) : null,
  ajoute_le: String(r.ajoute_le),
});

export class Coffre {
  constructor(private readonly db: D1Database) {}

  /** Range un fichier. Déjà présent (même empreinte, même bail) : renvoie l'existant, `deja: true`. */
  async ajouter(n: NouveauFichier, now: Date): Promise<{ fichier: Fichier; deja: boolean }> {
    verifier(n);
    const sha = await sha256Hex(n.data);
    const existant = await this.db
      .prepare("SELECT * FROM fichiers WHERE sha256 = ? AND bail_id IS ?")
      .bind(sha, n.bail_id)
      .first<Row>();
    if (existant) return { fichier: fichierDe(existant), deja: true };
    const parts = decouper(n.data);
    const id = `f_${now.getTime().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const f: Fichier = {
      id,
      bail_id: n.bail_id,
      bien_id: n.bien_id,
      type: n.type,
      nom_fichier: n.nom_fichier.trim(),
      mime: n.mime || mimeDe(n.nom_fichier),
      taille: n.data.length,
      sha256: sha,
      morceaux: parts.length,
      date_document: n.date_document ?? null,
      source: n.source,
      source_ref: n.source_ref ?? null,
      note: n.note ?? null,
      meta: n.meta ?? null,
      ajoute_le: now.toISOString(),
    };
    const fiche = this.db
      .prepare(
        `INSERT INTO fichiers (id, bail_id, bien_id, type, nom_fichier, mime, taille, sha256, morceaux, date_document, source, source_ref, note, meta, ajoute_le)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(f.id, f.bail_id, f.bien_id, f.type, f.nom_fichier, f.mime, f.taille, f.sha256, f.morceaux, f.date_document, f.source, f.source_ref, f.note, f.meta ? JSON.stringify(f.meta) : null, f.ajoute_le);
    if (parts.length <= MORCEAUX_PAR_BATCH) {
      // Fiche et morceaux dans un seul batch D1 (une transaction) : jamais de fiche sans tous ses morceaux.
      await this.db.batch([fiche, ...parts.map((p, i) => this.db.prepare("INSERT INTO morceaux (fichier_id, n, data) VALUES (?, ?, ?)").bind(id, i, p))]);
    } else {
      // Gros fichier : morceaux en transit par petits batchs, puis fiche + recopie + vidage du transit en un seul batch.
      for (let i = 0; i < parts.length; i += MORCEAUX_PAR_BATCH) {
        await this.db.batch(
          parts.slice(i, i + MORCEAUX_PAR_BATCH).map((p, k) => this.db.prepare("INSERT INTO morceaux_attente (depot_id, n, data, ajoute_le) VALUES (?, ?, ?, ?)").bind(id, i + k, p, f.ajoute_le)),
        );
      }
      await this.db.batch([
        fiche,
        this.db.prepare("INSERT INTO morceaux (fichier_id, n, data) SELECT depot_id, n, data FROM morceaux_attente WHERE depot_id = ? ORDER BY n").bind(id),
        this.db.prepare("DELETE FROM morceaux_attente WHERE depot_id = ?").bind(id),
      ]);
      const { n } = (await this.db.prepare("SELECT COUNT(*) AS n FROM morceaux WHERE fichier_id = ?").bind(id).first<{ n: number }>())!;
      if (n !== parts.length) throw new CoffreError("CORROMPU", `${id} : ${n} morceaux écrits sur ${parts.length}`);
    }
    return { fichier: f, deja: false };
  }

  async fiche(id: string): Promise<Fichier | null> {
    const r = await this.db.prepare("SELECT * FROM fichiers WHERE id = ?").bind(id).first<Row>();
    return r ? fichierDe(r) : null;
  }

  /** Contenu complet, vérifié contre l'empreinte. */
  async lire(id: string): Promise<{ fichier: Fichier; data: Uint8Array } | null> {
    const f = await this.fiche(id);
    if (!f) return null;
    const { results } = await this.db.prepare("SELECT n, data FROM morceaux WHERE fichier_id = ? ORDER BY n").bind(id).all<{ n: number; data: ArrayBuffer | number[] }>();
    if (results.length !== f.morceaux) throw new CoffreError("CORROMPU", `${id} : ${results.length} morceaux sur ${f.morceaux}`);
    const data = recoller(results.map((r) => new Uint8Array(r.data as ArrayBuffer)));
    if ((await sha256Hex(data)) !== f.sha256) throw new CoffreError("CORROMPU", `${id} : empreinte différente`);
    return { fichier: f, data };
  }

  async lister(filtre: { bail_id?: string; bien_id?: string; type?: string } = {}): Promise<Fichier[]> {
    const cond: string[] = [];
    const vals: unknown[] = [];
    if (filtre.bail_id) (cond.push("bail_id = ?"), vals.push(filtre.bail_id));
    if (filtre.bien_id) (cond.push("bien_id = ?"), vals.push(filtre.bien_id));
    if (filtre.type) (cond.push("type = ?"), vals.push(filtre.type));
    const sql = `SELECT * FROM fichiers${cond.length ? ` WHERE ${cond.join(" AND ")}` : ""} ORDER BY COALESCE(date_document, substr(ajoute_le, 1, 10)) DESC, ajoute_le DESC`;
    const { results } = await this.db.prepare(sql).bind(...vals).all<Row>();
    return results.map(fichierDe);
  }

  async volume(): Promise<{ fichiers: number; octets: number }> {
    const r = await this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(taille), 0) AS o FROM fichiers").first<{ n: number; o: number }>();
    return { fichiers: Number(r?.n ?? 0), octets: Number(r?.o ?? 0) };
  }
}
