// Production d'un avis ou d'une quittance : calcul, PDF, rangement dans D1. Partagé par les outils MCP et le cycle.
import { appelsAInscrire, type Avis, avisEcheance, type Quittance, quittance } from "./domain/calcul.js";
import { nomFichier, pdfAvis, pdfQuittance } from "./domain/pdf.js";
import type { Bail } from "./domain/types.js";
import type { Store } from "./store.js";

export interface Document {
  id: string;
  nom: string;
  pdf: Uint8Array;
}

async function ranger(store: Store, bail: Bail, type: "avis" | "quittance", mois: string, pdf: Uint8Array, montant: number, contenu: unknown, now: string): Promise<Document> {
  const id = `${type}-${bail.id}-${mois}`;
  const nom = nomFichier(type, mois, bail);
  await store.enregistrerDocument({ id, bail_id: bail.id, type, mois, nom_fichier: nom, montant, contenu, pdf }, now);
  return { id, nom, pdf };
}

/** Inscrit les appels du mois s'ils manquent (sauf `inscrire: false`), puis produit et range l'avis. */
export async function produireAvis(store: Store, bail: Bail, mois: string, o: { editeLe: string; now: string; inscrire?: boolean }): Promise<{ avis: Avis; doc: Document; inscrits: number[] }> {
  let ec = await store.ecritures(bail.id);
  const inscrits: number[] = [];
  if (o.inscrire !== false && !ec.some((e) => e.periode === mois && (e.type === "appel_loyer" || e.type === "appel_charge"))) {
    const appels = appelsAInscrire(bail, mois);
    inscrits.push(...(await store.ajouterEcritures(appels, o.now)));
    await store.journal("appels_inscrits", bail.id, { mois, appels }, o.now);
    ec = await store.ecritures(bail.id);
  }
  const avis = avisEcheance(bail, ec, mois, o.editeLe);
  const pdf = await pdfAvis(avis, bail, await store.bien(bail.bien_id), await store.bailleur());
  return { avis, inscrits, doc: await ranger(store, bail, "avis", mois, pdf, avis.total_a_payer, avis, o.now) };
}

export async function produireQuittance(store: Store, bail: Bail, mois: string, o: { editeLe: string; now: string }): Promise<{ q: Quittance; doc: Document }> {
  const q = quittance(bail, await store.ecritures(bail.id), mois, o.editeLe);
  const pdf = await pdfQuittance(q, bail, await store.bien(bail.bien_id), await store.bailleur());
  return { q, doc: await ranger(store, bail, "quittance", q.periode.mois, pdf, q.montants.total, q, o.now) };
}
