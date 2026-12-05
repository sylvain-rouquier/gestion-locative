// Le cycle quotidien (cron du Worker, sans IA) : virements Qonto → compte des locataires, puis avis, quittances et
// relances. MODE TEST : chaque mail part à la boîte immo de Sylvain, jamais au locataire (voir services/gmail.ts).
import { appelsAInscrire, dateEcheance, euros, periodeDuBail } from "./domain/calcul.js";
import { type Action, actionsDuJour, ajouterJours, ecrituresDuVirement, rapprocher } from "./domain/cycle.js";
import { mailAlerteLoyer, mailAvis, mailQuittance, mailRelanceAssurance, mailRelanceLoyer, type Message } from "./domain/messages.js";
import type { Bail, Ecriture } from "./domain/types.js";
import { produireAvis, produireQuittance } from "./documents.js";
import { BOITE_IMMO, envoyerTest } from "./services/gmail.js";
import { creditsBanque } from "./services/enablebanking.js";
import { type Credit, creditsDepuis } from "./services/qonto.js";
import { type CompteBancaire, type Env, Store } from "./store.js";

const BIENS = ["ancely", "causses", "amouroux"] as const;
/** Fenêtre de relecture des virements : un virement arrivé pendant une panne du cron est rattrapé. */
const FENETRE_QONTO_JOURS = 20;

/**
 * D'où le cycle lit les virements d'un bien : la banque en direct (Enable Banking) dès que son compte est lié et que
 * cycle_depuis est atteint, sinon Qonto. Jamais les deux pour le même bien, sinon un virement serait compté deux fois.
 */
export function sourceDuBien(compte: CompteBancaire | undefined, today: string, fenetreDebut: string): { source: "qonto"; depuis: string } | { source: "banque"; depuis: string; uid: string } {
  if (compte?.cycle_depuis && compte.cycle_depuis <= today) return { source: "banque", depuis: compte.cycle_depuis > fenetreDebut ? compte.cycle_depuis : fenetreDebut, uid: compte.account_uid };
  return { source: "qonto", depuis: fenetreDebut };
}

/** Source de l'écriture d'un virement : « banque » pour une opération lue par Enable Banking (id eb:…). */
export const sourceEcriture = (virementId: string): "banque" | "qonto" => (virementId.startsWith("eb:") ? "banque" : "qonto");

export interface Rapport {
  date: string;
  essai: boolean;
  virements: { id: string; bien: string; date: string; montant: number; libelle: string; statut: string; bail?: string; motif?: string }[];
  actions: (Action & { resume: string; statut: "fait" | "prevu" | "echec"; erreur?: string })[];
  erreurs: string[];
}

export async function lancerCycle(env: Env, o: { today: string; now: string; essai: boolean }): Promise<Rapport> {
  const store = new Store(env.DB);
  const rapport: Rapport = { date: o.today, essai: o.essai, virements: [], actions: [], erreurs: [] };
  const baux = await store.baux();
  const ecritures = new Map<string, Ecriture[]>();
  for (const b of baux) ecritures.set(b.id, await store.ecritures(b.id));

  // 1. Virements entrants (lecture seule : Qonto, ou la banque en direct pour un compte lié).
  const comptes = new Map((await store.comptesBancaires()).map((c) => [c.bien_id, c]));
  for (const bien of BIENS) {
    const src = sourceDuBien(comptes.get(bien), o.today, ajouterJours(o.today, -FENETRE_QONTO_JOURS));
    try {
      let credits: Credit[];
      if (src.source === "banque") {
        try {
          credits = await creditsBanque(env, src.uid, src.depuis);
        } catch (e) {
          if (!o.essai) await store.noterLectureCompte(bien, (e as Error).message, o.now);
          throw e;
        }
        if (!o.essai) await store.noterLectureCompte(bien, null, o.now);
      } else credits = await creditsDepuis(env, bien, src.depuis);
      const vus = await store.qontoVus(credits.map((c) => c.id));
      for (const c of credits.filter((c) => !vus.has(c.id))) {
        const r = rapprocher(c, baux.filter((b) => b.bien_id === bien), ecritures);
        const ligne = { id: c.id, bien, date: c.date, montant: c.montant / 100, libelle: c.libelle, statut: r.statut, bail: "bail_id" in r ? r.bail_id : undefined, motif: "motif" in r ? r.motif : undefined };
        rapport.virements.push(ligne);
        if (o.essai) continue;
        let ecritureId: number | null = r.statut === "deja_au_compte" ? (r.ecriture_id ?? null) : null;
        if (r.statut === "affecte") {
          // Virement d'entrée (dépôt + premier loyer) : ventilé en paiement_dg + paiement (LIFE-245).
          const ecs = ecrituresDuVirement(r.bail_id, c, sourceEcriture(c.id), r.depot);
          const ids = await store.ajouterEcritures(ecs, o.now);
          ecritureId = ids[0] ?? null;
          ecritures.set(r.bail_id, await store.ecritures(r.bail_id));
          await store.journal("paiement_qonto", r.bail_id, { ecriture_id: ecritureId, ...ecs[0], ...(r.depot ? { depot: r.depot, ecritures: ecs.map((e, i) => ({ id: ids[i], ...e })) } : {}) }, o.now);
        }
        await store.noterQonto({ id: c.id, bien_id: bien, date: c.date, montant: c.montant, libelle: c.libelle, statut: r.statut, bail_id: ligne.bail ?? null, ecriture_id: ecritureId, motif: ligne.motif ?? null }, o.now);
      }
    } catch (e) {
      rapport.erreurs.push(`${src.source === "banque" ? "Banque" : "Qonto"} ${bien} : ${(e as Error).message}`);
    }
  }

  // 2. Avis, quittances, relances.
  const envois = await store.envois();
  for (const bail of baux) {
    for (const a of actionsDuJour(bail, ecritures.get(bail.id) ?? [], envois, o.today)) {
      const resume = `${a.type} ${a.mois} : ${bail.prenom} ${bail.nom}`;
      if (o.essai) {
        rapport.actions.push({ ...a, resume, statut: "prevu" });
        continue;
      }
      try {
        await executer(env, store, bail, a, o);
        ecritures.set(bail.id, await store.ecritures(bail.id));
        rapport.actions.push({ ...a, resume, statut: "fait" });
      } catch (e) {
        rapport.actions.push({ ...a, resume, statut: "echec", erreur: (e as Error).message });
        await store.journal("cycle_echec", bail.id, { action: a, erreur: (e as Error).message }, o.now);
      }
    }
  }
  if (!o.essai) await store.journal("cycle", o.today, { date: o.today, virements: rapport.virements.length, actions: rapport.actions.map((a) => `${a.resume} (${a.statut})`), erreurs: rapport.erreurs }, o.now);
  return rapport;
}

async function executer(env: Env, store: Store, bail: Bail, a: Action, o: { today: string; now: string }) {
  if (a.type === "appels") {
    // L'avis du mois est déjà parti : on inscrit seulement les appels, sans mail.
    const appels = appelsAInscrire(bail, a.mois);
    await store.ajouterEcritures(appels, o.now);
    await store.journal("appels_inscrits", bail.id, { mois: a.mois, appels, par: "cycle" }, o.now);
    return;
  }
  let msg: Message;
  let doc: { id: string; nom: string; pdf: Uint8Array } | undefined;
  let pour: string | null = bail.email;
  switch (a.type) {
    case "avis": {
      const r = await produireAvis(store, bail, a.mois, { editeLe: o.today, now: o.now });
      doc = r.doc;
      msg = mailAvis(bail, a.mois, r.avis.total_a_payer, r.avis.date_echeance);
      break;
    }
    case "quittance": {
      const r = await produireQuittance(store, bail, a.mois, { editeLe: o.today, now: o.now });
      doc = r.doc;
      msg = mailQuittance(bail, a.mois);
      break;
    }
    case "relance_loyer":
      msg = mailRelanceLoyer(bail, a.mois, a.manque ?? 0);
      break;
    case "relance_assurance":
      msg = mailRelanceAssurance(bail);
      break;
    case "alerte_loyer":
      msg = mailAlerteLoyer(bail, a.mois, a.manque ?? 0);
      pour = null; // pour Sylvain seul
      break;
  }
  const gmailId = await envoyerTest(env, { pour, sujet: msg.sujet, texte: msg.texte, pj: doc ? { nom: doc.nom, pdf: doc.pdf } : undefined });
  await store.enregistrerEnvoi(
    { bail_id: bail.id, type: a.type, mois: a.mois, palier: a.palier, destinataire: BOITE_IMMO, pour, sujet: msg.sujet, document_id: doc?.id ?? null, gmail_id: gmailId, statut: a.type === "alerte_loyer" ? "signale" : "envoye" },
    o.now,
  );
  await store.journal(`envoi_${a.type}`, bail.id, { mois: a.mois, palier: a.palier, pour, gmail_id: gmailId, mode: "test" }, o.now);
}

/** Résumé lisible pour le brief du matin : retards, virements à affecter, derniers envois. */
export async function resume(env: Env, today: string) {
  const store = new Store(env.DB);
  const baux = (await store.baux()).filter((b) => b.statut === "actif" || b.statut === "preavis");
  const retards: { bail: string; locataire: string; mois: string; manque: number; echeance: string }[] = [];
  for (const b of baux) {
    const ec = await store.ecritures(b.id);
    const mois = [...new Set(ec.filter((e) => e.periode && e.type.startsWith("appel_")).map((e) => e.periode!))].sort();
    for (const m of mois) {
      const du = ec.filter((e) => !e.type.endsWith("_dg") && (e.periode === null || e.periode <= m)).reduce((s, e) => s + e.montant, 0);
      if (du >= 0) continue;
      let echeance: string;
      try {
        echeance = dateEcheance(b, periodeDuBail(b, m));
      } catch {
        continue;
      }
      if (echeance < today) retards.push({ bail: b.id, locataire: `${b.prenom} ${b.nom}`, mois: m, manque: -du / 100, echeance });
      break; // le plus ancien mois impayé suffit
    }
  }
  return {
    date: today,
    mode: "test : tous les mails vont à la boîte immo",
    retards,
    virements_a_affecter: (await store.qontoAAffecter()).map((v: any) => ({ ...v, montant: v.montant / 100 })),
    derniers_envois: await store.derniersEnvois(15),
    total_retards: euros(Math.round(retards.reduce((s, r) => s + r.manque, 0) * 100)),
  };
}
