// Règles du cycle mensuel, sans effet de bord : quoi envoyer aujourd'hui, à quel locataire, et à qui revient un virement.
import { appelsDuMois, dateEcheance, MetierError, montantsDuMois, periodeDuBail, solde, soldeDepot } from "./calcul.js";
import { EN_COURS } from "./recherche.js";
import type { Bail, Ecriture } from "./types.js";

/** Premier mois géré par le cycle : rien n'est envoyé pour les mois d'avant (Qalimo s'en est occupé). */
export const DEBUT_CYCLE = "2026-12";
/** Jour du mois où partent les avis du mois suivant (Qalimo : entre le 26 et le 29). */
export const JOUR_AVIS = 25;
/** Relance du loyer : J+11 après l'échéance, comme le « Loyer non reçu » de Qalimo (le 16 pour une échéance le 5). */
export const RELANCE_LOYER_J = 11;
/** Au-delà, plus de mail automatique : Sylvain est prévenu. */
export const ALERTE_LOYER_J = 21;
/** Attestation d'assurance absente ou expirée : rappel toutes les 2 semaines, comme Qalimo. */
export const RELANCE_ASSURANCE_JOURS = 14;

/** `appels` : inscription des appels du mois au compte, sans mail (l'avis du mois est déjà parti). */
export type TypeEnvoi = "avis" | "appels" | "quittance" | "relance_loyer" | "relance_assurance" | "alerte_loyer";
export interface Action {
  bail_id: string;
  type: TypeEnvoi;
  mois: string;
  palier: number;
  /** Pour une relance de loyer : ce qui manque, en centimes. */
  manque?: number;
}
export interface EnvoiFait {
  bail_id: string;
  type: TypeEnvoi;
  mois: string;
  palier: number;
  cree_le: string;
}

const moisDe = (d: string) => d.slice(0, 7);
export function moisSuivant(mois: string): string {
  const [y, m] = mois.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
export function ajouterJours(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const ecartJours = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function couvre(bail: Bail, mois: string): boolean {
  try {
    periodeDuBail(bail, mois);
    return true;
  } catch (e) {
    if (e instanceof MetierError) return false;
    throw e;
  }
}

/** Ce que le cycle doit faire aujourd'hui pour un bail, compte tenu de ce qui est déjà parti. */
export function actionsDuJour(bail: Bail, ecritures: Ecriture[], envois: EnvoiFait[], today: string): Action[] {
  if (!EN_COURS.has(bail.statut)) return [];
  const deja = (type: TypeEnvoi, mois: string, palier = 1) => envois.some((e) => e.bail_id === bail.id && e.type === type && e.mois === mois && e.palier === palier);
  const out: Action[] = [];
  const mois = moisDe(today);

  // Avis du mois suivant, à partir du 25 (rattrapé les jours suivants si le cron a manqué).
  const prochain = moisSuivant(mois);
  if (Number(today.slice(8)) >= JOUR_AVIS && prochain >= DEBUT_CYCLE && couvre(bail, prochain) && !deja("avis", prochain)) {
    out.push({ bail_id: bail.id, type: "avis", mois: prochain, palier: 1 });
  }

  // Mois courant sans appel inscrit (mois d'entrée d'un bail créé sans ses appels, avis fait en aperçu…) : rattrapé
  // tout de suite, sinon le compte reste en crédit, sans quittance ni relance (LIFE-245). L'avis part s'il n'est pas
  // déjà parti ; sinon les appels sont inscrits sans renvoyer l'avis.
  const appelsCourants = appelsDuMois(ecritures, mois);
  if (!appelsCourants && mois >= DEBUT_CYCLE && couvre(bail, mois)) {
    out.push({ bail_id: bail.id, type: deja("avis", mois) ? "appels" : "avis", mois, palier: 1 });
  }

  // Mois appelés à partir de DEBUT_CYCLE, jusqu'au mois courant.
  const moisAppeles = [...new Set(ecritures.filter((e) => e.periode && (e.type === "appel_loyer" || e.type === "appel_charge")).map((e) => e.periode!))]
    .filter((m) => m >= DEBUT_CYCLE && m <= mois)
    .sort();
  for (const m of moisAppeles) {
    const du = solde(ecritures, (e) => e.periode === null || e.periode <= m);
    if (du >= 0) {
      // Mois soldé : quittance (une fois).
      if (!deja("quittance", m) && appelsDuMois(ecritures, m)) out.push({ bail_id: bail.id, type: "quittance", mois: m, palier: 1 });
      continue;
    }
    const echeance = dateEcheance(bail, periodeDuBail(bail, m));
    const retard = ecartJours(echeance, today);
    if (retard >= ALERTE_LOYER_J && !deja("alerte_loyer", m)) out.push({ bail_id: bail.id, type: "alerte_loyer", mois: m, palier: 1, manque: -du });
    else if (retard >= RELANCE_LOYER_J && retard < ALERTE_LOYER_J && !deja("relance_loyer", m)) out.push({ bail_id: bail.id, type: "relance_loyer", mois: m, palier: 1, manque: -du });
  }

  // Assurance absente ou expirée : premier rappel, puis toutes les 2 semaines.
  const fin = bail.assurance?.fin ?? null;
  const sansAssurance = !bail.assurance || (fin !== null && fin < today);
  // Pas de rappel à un locataire qui part (préavis) : l'attestation ne servirait plus.
  if (sansAssurance && bail.debut <= today && bail.statut !== "preavis") {
    const derniers = envois.filter((e) => e.bail_id === bail.id && e.type === "relance_assurance").map((e) => e.cree_le.slice(0, 10)).sort();
    const dernier = derniers.at(-1);
    if (!dernier || ecartJours(dernier, today) >= RELANCE_ASSURANCE_JOURS) {
      out.push({ bail_id: bail.id, type: "relance_assurance", mois, palier: derniers.length + 1 });
    }
  }
  return out;
}

// ─── Rapprochement des virements Qonto ───────────────────────────────────────────────────────────────────────────

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** Virements qui ne sont pas des loyers : remises bancaires, virements de Sylvain lui-même. */
const PAS_UN_LOYER = [/^\*? ?REM /, /\bROUQUIER\b/, /\bOFFRE\b/];

export interface Virement {
  id: string;
  date: string;
  montant: number; // centimes, positif
  libelle: string;
}
export type Rapprochement =
  /** `depot` : part du virement (centimes) à inscrire en paiement du dépôt de garantie (virement d'entrée). */
  | { statut: "affecte"; bail_id: string; depot?: number }
  | { statut: "deja_au_compte"; bail_id: string; ecriture_id?: number }
  | { statut: "a_affecter"; motif: string; candidats: string[] }
  | { statut: "ignore"; motif: string };

/**
 * À quel bail d'un bien revient un virement entrant : par le nom du locataire dans le libellé (« INST M SAENZ BLANCO
 * CARLOS A », « Virement de Maxence CRETE »). Un seul bail en cours du bien doit correspondre, sinon on laisse Sylvain
 * trancher. Un paiement déjà au compte (même montant, à 4 jours près, importé de Qalimo ou saisi) n'est pas doublé.
 */
export function rapprocher(v: Virement, baux: Bail[], ecrituresParBail: Map<string, Ecriture[]>): Rapprochement {
  const lib = ` ${norm(v.libelle)} `;
  if (v.montant <= 0) return { statut: "ignore", motif: "pas un crédit" };
  if (PAS_UN_LOYER.some((r) => r.test(lib.trim()))) return { statut: "ignore", motif: "pas un loyer" };
  const mots = (s: string) => norm(s).split(" ").filter((w) => w.length >= 3);
  const candidats = baux.filter((b) => {
    const noms = mots(b.nom);
    return noms.length > 0 && noms.some((w) => lib.includes(` ${w} `));
  });
  const enCours = candidats.filter((b) => EN_COURS.has(b.statut) || b.fin >= ajouterJours(v.date, -45));
  const retenus = enCours.length > 0 ? enCours : candidats;
  if (retenus.length !== 1) {
    return { statut: "a_affecter", motif: retenus.length === 0 ? "aucun locataire reconnu dans le libellé" : "plusieurs locataires possibles", candidats: retenus.map((b) => b.id) };
  }
  const bail = retenus[0]!;
  // Déjà au compte : un paiement du même montant à 4 jours près, ou plusieurs écritures du même jour qui font ensemble ce
  // montant (Qalimo coupe un virement « loyer + dépôt » en paiement et paiement_dg). Deux virements distincts de la même
  // source (même lecteur bancaire) ne se confondent pas ; un virement lu par la banque en direct (eb:…) retrouve en
  // revanche le même virement déjà inscrit depuis Qonto, au moment de la bascule (LIFE-227).
  const source = v.id.startsWith("eb:") ? "banque" : "qonto";
  const proches = (ecrituresParBail.get(bail.id) ?? []).filter(
    (e) => (e.type === "paiement" || e.type === "paiement_dg") && Math.abs(ecartJours(e.date, v.date)) <= 4 && (e.source !== source || e.source_id === v.id),
  );
  const seul = proches.find((e) => e.montant === v.montant);
  if (seul) return { statut: "deja_au_compte", bail_id: bail.id, ecriture_id: seul.id };
  const parJour = new Map<string, Ecriture[]>();
  for (const e of proches) parJour.set(e.date, [...(parJour.get(e.date) ?? []), e]);
  for (const groupe of parJour.values()) {
    if (groupe.length > 1 && groupe.reduce((s, e) => s + e.montant, 0) === v.montant) return { statut: "deja_au_compte", bail_id: bail.id, ecriture_id: groupe[0]!.id };
  }
  const depot = depotDansVirement(bail, ecrituresParBail.get(bail.id) ?? [], v);
  return depot > 0 ? { statut: "affecte", bail_id: bail.id, depot } : { statut: "affecte", bail_id: bail.id };
}

/** Fenêtre autour de l'entrée où un virement peut être le virement d'entrée (dépôt + premier loyer). */
export const FENETRE_ENTREE_JOURS = 60;

/**
 * Virement d'entrée (LIFE-245) : quand le dépôt de garantie appelé n'est pas encore payé et que ce virement, ajouté aux
 * paiements déjà reçus depuis l'entrée, fait exactement dépôt + premier loyer (en un ou plusieurs virements), le dépôt
 * en fait partie. Rend le montant du dépôt encore dû (centimes) ; 0 sinon. Le reste du virement est un paiement de loyer.
 */
export function depotDansVirement(bail: Bail, ecritures: Ecriture[], v: Virement): number {
  const depotDu = -soldeDepot(ecritures);
  if (depotDu <= 0) return 0;
  const depuis = ajouterJours(bail.debut, -FENETRE_ENTREE_JOURS);
  if (v.date < depuis || v.date > ajouterJours(bail.debut, FENETRE_ENTREE_JOURS)) return 0;
  const recus = ecritures.filter((e) => e.type === "paiement" && e.date >= depuis).reduce((s, e) => s + e.montant, 0);
  const total = recus + v.montant;
  const moisEntree = moisDe(bail.debut);
  const premierLoyer = appelsDuMois(ecritures, moisEntree)?.total ?? montantsDuMois(bail, periodeDuBail(bail, moisEntree)).total;
  // Premier loyer appelé, ou tout ce qui est appelé à ce jour (entrée en fin de mois : prorata + mois suivant).
  const attendus = new Set([depotDu + premierLoyer]);
  const appele = -solde(ecritures, (e) => e.periode !== null);
  if (appele > 0) attendus.add(depotDu + appele);
  return attendus.has(total) ? depotDu : 0;
}

/**
 * Écritures d'un virement affecté : un paiement, ou pour un virement d'entrée le paiement du dépôt et celui du loyer.
 * Quand le virement est plus petit que le dépôt (dépôt payé en plusieurs fois, déjà inscrit en paiement), le reste du
 * dépôt est reclassé par une écriture inverse (paiement négatif) et son paiement_dg : rien n'est supprimé.
 */
export function ecrituresDuVirement(bailId: string, v: Virement, source: Ecriture["source"], depot = 0): Ecriture[] {
  const base = { bail_id: bailId, date: v.date, periode: null, source };
  const dg = Math.min(depot, v.montant);
  const out: Ecriture[] = [];
  if (v.montant - dg > 0) out.push({ ...base, type: "paiement", montant: v.montant - dg, libelle: v.libelle, source_id: v.id });
  if (dg > 0) out.push({ ...base, type: "paiement_dg", montant: dg, libelle: `${v.libelle} (dépôt de garantie)`, source_id: dg === v.montant ? v.id : `${v.id}#dg` });
  const reste = depot - dg;
  if (reste > 0) {
    const r = { ...base, libelle: "Reclassement en dépôt de garantie", source: "agent" as const, source_id: null };
    out.push({ ...r, type: "paiement", montant: -reste }, { ...r, type: "paiement_dg", montant: reste });
  }
  return out;
}
