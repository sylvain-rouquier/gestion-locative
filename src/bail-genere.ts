// Génération du bail d'un locataire (LIFE-224) : texte du modèle Qalimo, PDF, rangement dans le coffre.
// Rien n'est envoyé : le PDF est rangé (type « bail », source « gestion ») et donné par un lien signé.
import { Coffre, type Fichier } from "./coffre.js";
import { bailPdf, type PolicesTtf } from "./domain/bail-pdf.js";
import { type DonneesBail, texteBail, verifierDonnees } from "./domain/bail-texte.js";
import type { Bail } from "./domain/types.js";
import type { Env } from "./store.js";
import { Store } from "./store.js";

const irlDe = (t: string | null, v: number | null): DonneesBail["irl"] | undefined => {
  const m = t ? /^T([1-4]) (\d{4})$/.exec(t) : null;
  return m && v ? { trimestre: Number(m[1]), annee: Number(m[2]), valeur: v } : undefined;
};

export function nomFichierBail(bail: Bail, version: number): string {
  return `Bail_${bail.prenom.replace(/\s+/g, "-")}_${bail.nom.replace(/\s+/g, "-")}_v${version}.pdf`;
}

export async function genererBail(env: Env, bail: Bail, polices: PolicesTtf, now: Date): Promise<{ fichier: Fichier; pages: number; version: number }> {
  const store = new Store(env.DB);
  const [bailleur, bien, fiche, surfaces] = await Promise.all([store.bailleurComplet(), store.bien(bail.bien_id), store.fiche(bail.bien_id), store.surfaces(bail.bien_id)]);
  const d: Partial<DonneesBail> = {
    naissance_lieu: bail.naissance_lieu ?? undefined,
    adresse: bail.adresse_precedente ?? undefined,
    surface_privative: surfaces[bail.chambre] ?? undefined,
    irl: irlDe(bail.irl_trimestre, bail.irl_valeur),
    dernier_loyer: bail.dernier_loyer && bail.dernier_loyer_le ? { montant: bail.dernier_loyer, verse_le: bail.dernier_loyer_le } : null,
  };
  verifierDonnees(bail, bailleur, bien, fiche, d);
  const blocs = texteBail(bail, bailleur, bien, fiche!, d);
  const coffre = new Coffre(env.COFFRE);
  const version = (await coffre.lister({ bail_id: bail.id, type: "bail" })).filter((f) => f.source === "gestion").length + 1;
  const r = await bailPdf(blocs, { titre: `Bail ${bail.prenom} ${bail.nom} — ${bien.adresse}, chambre ${bail.chambre}`, auteur: bailleur.nom }, polices);
  const { fichier } = await coffre.ajouter(
    {
      bail_id: bail.id,
      bien_id: bail.bien_id,
      type: "bail",
      nom_fichier: nomFichierBail(bail, version),
      mime: "application/pdf",
      data: r.pdf,
      date_document: now.toISOString().slice(0, 10),
      source: "gestion",
      note: `bail généré (modèle Qalimo « Colocation - Bail individuel - Meublé »), version ${version}, ${r.pages} pages`,
      meta: { signatures: r.signatures, pages: r.pages, version },
    },
    now,
  );
  return { fichier, pages: r.pages, version };
}

