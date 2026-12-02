// Création d'un bail (nouveau locataire), LIFE-216 : règles pures, sans base. L'outil MCP `bail_creer` s'en sert.
import { checkDate, MetierError } from "./calcul.js";
import type { Assurance, Bail, Garant } from "./types.js";

export interface NouveauBail {
  bien: string;
  chambre: number;
  prenom: string;
  nom: string;
  debut: string;
  /** Défaut : debut + duree_mois − 1 jour. */
  fin?: string;
  duree_mois?: number; // défaut 12
  type?: Bail["type"]; // défaut meublé
  loyer_hc: number; // centimes
  charges: number; // centimes
  type_charges?: Bail["type_charges"]; // défaut provision
  depot: number; // centimes
  jour_echeance?: number; // défaut 5
  email?: string | null;
  telephone?: string | null;
  naissance?: string | null;
  signature?: string | null;
  garant?: Garant | null;
  assurance?: Assurance | null;
  qalimo_tenant_id?: number | null;
}

export const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Dernier jour d'un bail de `mois` mois commençant le `debut` (2026-12-15 + 12 → 2027-12-14). */
export function finParDefaut(debut: string, mois: number): string {
  const [y, m, d] = debut.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + mois, d));
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/**
 * Construit le bail à insérer. Refuse une chambre déjà occupée sur la période (un bail actif ou en préavis dont la fin
 * est au moins au début du nouveau), un id déjà pris et des montants incohérents.
 */
export function construireBail(n: NouveauBail, existants: Bail[], chambresDuBien: number[]): Bail {
  if (!chambresDuBien.includes(n.chambre)) throw new MetierError("BAD_ARG", `chambre ${n.chambre} inconnue pour ${n.bien}`);
  checkDate(n.debut);
  const duree = n.duree_mois ?? 12;
  if (!Number.isInteger(duree) || duree < 1 || duree > 120) throw new MetierError("BAD_ARG", "duree_mois : 1 à 120");
  const fin = n.fin ?? finParDefaut(n.debut, duree);
  checkDate(fin);
  if (fin < n.debut) throw new MetierError("BAD_ARG", "fin avant le début");
  for (const v of [n.loyer_hc, n.charges, n.depot]) if (!Number.isInteger(v) || v < 0) throw new MetierError("BAD_ARG", "montants positifs attendus");
  if (n.loyer_hc === 0) throw new MetierError("BAD_ARG", "loyer_hc nul");
  const jour = n.jour_echeance ?? 5;
  if (!Number.isInteger(jour) || jour < 1 || jour > 28) throw new MetierError("BAD_ARG", "jour_echeance : 1 à 28");
  const prenom = n.prenom.trim();
  const nom = n.nom.trim().toUpperCase();
  if (!prenom || !nom) throw new MetierError("BAD_ARG", "prénom et nom requis");
  // Passage de relais le même jour (sortie à l'EDL de midi, entrée l'après-midi) : permis, comme dans Qalimo (Cochet → Dinguem-Nayal, 2026-12-04).
  const occupe = existants.find((b) => b.bien_id === n.bien && b.chambre === n.chambre && (b.statut === "actif" || b.statut === "preavis") && b.fin > n.debut);
  if (occupe) throw new MetierError("OCCUPEE", `chambre ${n.chambre} de ${n.bien} occupée jusqu'au ${occupe.fin} (${occupe.prenom} ${occupe.nom}, ${occupe.id}) : corrige d'abord ce bail (fin, statut)`);
  const id = `${n.bien}-ch${n.chambre}-${n.debut.slice(0, 7)}-${slug(nom)}`;
  if (existants.some((b) => b.id === id)) throw new MetierError("EXISTE", `bail déjà créé : ${id}`);
  if (n.qalimo_tenant_id != null && existants.some((b) => b.qalimo_tenant_id === n.qalimo_tenant_id)) throw new MetierError("EXISTE", `id Qalimo ${n.qalimo_tenant_id} déjà rattaché à un bail`);
  return {
    id,
    bien_id: n.bien,
    chambre: n.chambre,
    statut: "actif",
    prenom,
    nom,
    naissance: n.naissance ?? null,
    email: n.email ?? null,
    telephone: n.telephone ?? null,
    debut: n.debut,
    fin,
    duree_mois: duree,
    signature: n.signature ?? null,
    type: n.type ?? "meuble",
    loyer_hc: n.loyer_hc,
    charges: n.charges,
    type_charges: n.type_charges ?? "provision",
    depot: n.depot,
    jour_echeance: jour,
    irl_trimestre: null,
    irl_valeur: null,
    garant: n.garant ?? null,
    assurance: n.assurance ?? null,
    preavis: false,
    qalimo_tenant_id: n.qalimo_tenant_id ?? null,
    notes: [],
  };
}
