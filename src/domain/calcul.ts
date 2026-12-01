// Calculs purs : périodes, prorata, solde, contenu des avis d'échéance et des quittances.
import { type Bail, type Ecriture, TYPES_DG } from "./types.js";

export class MetierError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const MOIS_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function checkMois(mois: string): void {
  if (!MOIS_RE.test(mois)) throw new MetierError("BAD_MOIS", `mois attendu au format AAAA-MM : ${mois}`);
}
export function checkDate(d: string): void {
  if (!DATE_RE.test(d) || Number.isNaN(Date.parse(d + "T00:00:00Z"))) throw new MetierError("BAD_DATE", `date attendue au format AAAA-MM-JJ : ${d}`);
}

export const joursDansMois = (mois: string) => {
  const [y, m] = mois.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const pad = (n: number) => String(n).padStart(2, "0");
export const premierJour = (mois: string) => `${mois}-01`;
export const dernierJour = (mois: string) => `${mois}-${pad(joursDansMois(mois))}`;
const jourDe = (date: string) => Number(date.slice(8, 10));

/** Arrondi au centime le plus proche, demi vers le haut (comme Qalimo : 480 × 7/31 = 108,387 → 108,39). */
export const prorata = (montant: number, jours: number, total: number) => Math.round((montant * jours) / total);

export interface Periode {
  mois: string;
  debut: string;
  fin: string;
  jours: number;
  jours_mois: number;
  complet: boolean;
}

/** Partie du mois couverte par le bail (entrée ou sortie en cours de mois → prorata). */
export function periodeDuBail(bail: Pick<Bail, "debut" | "fin" | "id">, mois: string): Periode {
  checkMois(mois);
  const debut = bail.debut > premierJour(mois) ? bail.debut : premierJour(mois);
  const fin = bail.fin < dernierJour(mois) ? bail.fin : dernierJour(mois);
  if (debut > fin) throw new MetierError("HORS_BAIL", `le bail ${bail.id} ne couvre pas ${mois} (du ${bail.debut} au ${bail.fin})`);
  const jours = jourDe(fin) - jourDe(debut) + 1;
  const jours_mois = joursDansMois(mois);
  return { mois, debut, fin, jours, jours_mois, complet: jours === jours_mois };
}

export interface Montants {
  loyer: number;
  charges: number;
  total: number;
}

/** Loyer et charges attendus pour le mois, d'après le bail (prorata si le bail ne couvre qu'une partie du mois). */
export function montantsDuMois(bail: Bail, p: Periode): Montants {
  const loyer = p.complet ? bail.loyer_hc : prorata(bail.loyer_hc, p.jours, p.jours_mois);
  const charges = p.complet ? bail.charges : prorata(bail.charges, p.jours, p.jours_mois);
  return { loyer, charges, total: loyer + charges };
}

/** Date limite de paiement du mois : le jour d'échéance du bail, ou la date d'entrée si elle est plus tardive. */
export function dateEcheance(bail: Bail, p: Periode): string {
  const d = `${p.mois}-${pad(Math.min(bail.jour_echeance, p.jours_mois))}`;
  return d > p.debut ? d : p.debut;
}

/** Appels de loyer et de charges d'un mois déjà inscrits au compte. */
export function appelsDuMois(ecritures: Ecriture[], mois: string): Montants | null {
  const a = ecritures.filter((e) => e.periode === mois && (e.type === "appel_loyer" || e.type === "appel_charge"));
  if (a.length === 0) return null;
  const loyer = -a.filter((e) => e.type === "appel_loyer").reduce((s, e) => s + e.montant, 0);
  const charges = -a.filter((e) => e.type === "appel_charge").reduce((s, e) => s + e.montant, 0);
  return { loyer, charges, total: loyer + charges };
}

/** Solde des loyers (hors dépôt de garantie) : négatif = le locataire doit, positif = avoir en sa faveur. */
export function solde(ecritures: Ecriture[], filtre: (e: Ecriture) => boolean = () => true): number {
  return ecritures.filter((e) => !TYPES_DG.has(e.type) && filtre(e)).reduce((s, e) => s + e.montant, 0);
}

export function soldeDepot(ecritures: Ecriture[]): number {
  return ecritures.filter((e) => TYPES_DG.has(e.type)).reduce((s, e) => s + e.montant, 0);
}

// ─── Avis d'échéance ─────────────────────────────────────────────────────────────────────────────────────────────

export interface Avis {
  bail_id: string;
  periode: Periode;
  montants: Montants;
  /** Solde avant les appels du mois (négatif = dette reportée, positif = avoir déduit). */
  solde_anterieur: number;
  total_a_payer: number;
  date_echeance: string;
  edite_le: string;
  /** Les montants viennent du compte (appels déjà inscrits) ou du bail (appels à inscrire). */
  source: "compte" | "bail";
}

export function avisEcheance(bail: Bail, ecritures: Ecriture[], mois: string, editeLe: string): Avis {
  checkDate(editeLe);
  const p = periodeDuBail(bail, mois);
  const inscrits = appelsDuMois(ecritures, mois);
  const montants = inscrits ?? montantsDuMois(bail, p);
  // Tout le compte sauf les appels de ce mois et ceux des mois suivants.
  const anterieur = solde(ecritures, (e) => e.periode === null || e.periode < mois);
  const total = Math.max(0, montants.total - anterieur);
  return {
    bail_id: bail.id,
    periode: p,
    montants,
    solde_anterieur: anterieur,
    total_a_payer: total,
    date_echeance: dateEcheance(bail, p),
    edite_le: editeLe,
    source: inscrits ? "compte" : "bail",
  };
}

/** Écritures d'appel à inscrire au compte pour un mois (avant l'envoi de l'avis). */
export function appelsAInscrire(bail: Bail, mois: string): Ecriture[] {
  const p = periodeDuBail(bail, mois);
  const m = montantsDuMois(bail, p);
  const date = dateEcheance(bail, p);
  const libelle = p.complet ? null : `Prorata du ${p.debut.slice(8)}/${p.debut.slice(5, 7)} au ${p.fin.slice(8)}/${p.fin.slice(5, 7)} (${p.jours}/${p.jours_mois} j)`;
  const base = { bail_id: bail.id, date, periode: mois, libelle, source: "agent" as const, source_id: null };
  const out: Ecriture[] = [{ ...base, type: "appel_loyer", montant: -m.loyer }];
  if (m.charges > 0) out.push({ ...base, type: "appel_charge", montant: -m.charges });
  return out;
}

// ─── Quittance ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface Quittance {
  bail_id: string;
  periode: Periode;
  montants: Montants;
  /** Date du paiement qui solde le mois. */
  paye_le: string;
  solde_au: number;
  edite_le: string;
}

/**
 * Quittance d'un mois : seulement si le mois est entièrement payé, c.-à-d. si le compte (paiements compris, appels
 * jusqu'à ce mois inclus) est à zéro ou en avoir. Sinon PAIEMENT_PARTIEL (on fera un reçu, pas une quittance).
 * La date de paiement est celle du paiement qui fait passer ce solde à zéro.
 */
export function quittance(bail: Bail, ecritures: Ecriture[], mois: string, editeLe: string): Quittance {
  checkDate(editeLe);
  const p = periodeDuBail(bail, mois);
  const montants = appelsDuMois(ecritures, mois);
  if (!montants) throw new MetierError("PAS_D_APPEL", `aucun appel de loyer inscrit pour ${mois} : inscrire l'appel (avis d'échéance) avant la quittance`);
  const jusquA = (e: Ecriture) => e.periode === null || e.periode <= mois;
  const s = solde(ecritures, jusquA);
  if (s < 0) throw new MetierError("PAIEMENT_PARTIEL", `${mois} n'est pas entièrement payé : il manque ${(-s / 100).toFixed(2)} €`, { manque: -s });
  // Paiement qui solde le mois : on rejoue le compte dans l'ordre des dates.
  const appels = solde(ecritures, (e) => e.periode !== null && e.periode <= mois);
  const paiements = ecritures
    .filter((e) => !TYPES_DG.has(e.type) && e.periode === null)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.id ?? 0) - (b.id ?? 0));
  let cumul = appels;
  let paye_le: string | null = null;
  for (const e of paiements) {
    cumul += e.montant;
    if (cumul >= 0) {
      paye_le = e.date;
      break;
    }
  }
  if (!paye_le) paye_le = paiements.at(-1)?.date ?? editeLe; // mois couvert par un avoir antérieur
  return { bail_id: bail.id, periode: p, montants, paye_le, solde_au: solde(ecritures, (e) => e.date <= editeLe), edite_le: editeLe };
}

// ─── Format ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const nomMois = (mois: string) => `${MOIS_FR[Number(mois.slice(5, 7)) - 1]} ${mois.slice(0, 4)}`;
export const dateFr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** 123456 → « 1 234,56 € » (espace simple : les polices PDF standard n'ont pas l'espace fine). */
export function euros(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const ent = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${neg ? "-" : ""}${ent},${String(abs % 100).padStart(2, "0")} €`;
}
