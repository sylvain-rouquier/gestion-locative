// Le bail généré doit reprendre mot pour mot le modèle Qalimo « Colocation - Bail individuel - Meublé » (LIFE-224).
// Référence : test/qalimo/bail-individuel-meuble-ancely.txt, un vrai bail Qalimo (données personnelles remplacées).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type FicheBien, texteBail, texteBrut, verifierDonnees } from "../src/domain/bail-texte.js";
import type { Bien } from "../src/domain/types.js";
import { bail } from "./fixtures.js";

export const FICHE_ANCELY: FicheBien = {
  type_habitat: "habitation",
  regime: "copropriete",
  periode_construction: "entre 1949 et 1974",
  surface_habitable: 95,
  pieces_principales: 6,
  autres_parties: ["Salon avec cuisine", "WC", "Chambre 2", "Chambre 3", "Chambre 4", "Chambre 5", "Salle de bain 2", "Salle de bain 1", "Chambre 1"],
  equipements: ["cuisine équipée", "cuisine aménagée", "TV", "Lave Vaisselle", "Lave linge séchant", "Four"],
  chauffage: "individuel",
  eau_chaude: "individuel",
  tic: "Fibre",
  dpe: "D",
  zone_reglementee: true,
  immeuble_privatif: "",
  immeuble_commun: "",
  logement_privatif: "Chambre",
  logement_commun: "Salon, Cuisine, Salle de bain, Toilettes",
  charges_detail: ["Eau froide", "Electricité", "Internet (Fibre)", "Charges de copropriété"],
  conditions_specifiques: [
    { titre: "Ménage", texte: "Le ménage de tout l'appartement doit être fait à la sortie du locataire (cuisine, salon, salles de bains et chambre du locataire), à l'exception des autres parties privatives (chambres des autres colocataires). Il est important de faire le ménage régulièrement, chaque semaine, à tour de rôle entre colocataires. En cas de non-respect du ménage, l'intervention d'une femme de ménage pourra être facturée aux différents locataires." },
    { titre: "Literie", texte: "Lors du départ du locataire, l'alèse, la couette et les oreillers doivent être nettoyés au pressing, sur présentation du ticket de caisse. À défaut, le locataire devra racheter une couette et des oreillers équivalents neufs." },
    { titre: "Joints", texte: "Le remplacement des joints de la douche et de l'évier de la salle de bains est à la charge des locataires s'ils ont été détériorés ou s'ils sont dans un état moins bon que celui constaté lors de l'état des lieux d'entrée." },
  ],
  ville_signature: "Toulouse",
};

const bailleur = { nom: "Sylvain ROUQUIER", adresse: "25 Rue de l'Aqueduc", code_postal: "31500", ville: "Toulouse", email: null, naissance: "1990-01-01", naissance_lieu: "Toulouse" };
const bien: Bien = { id: "ancely", nom: "15 Ancely", adresse: "15 Allée d'Ancely", code_postal: "31300", ville: "Toulouse", iban: "FR76 0000 0000 0000 0000 0000 000", beneficiaire: "Sylvain ROUQUIER" };
const b = bail({ id: "ancely-ch5-2026-12-testeur", bien_id: "ancely", chambre: 5, prenom: "Jean", nom: "TESTEUR", naissance: "2000-02-01", debut: "2026-12-04", fin: "2027-12-03", loyer_hc: 51000, charges: 6000, depot: 51000 });
const donnees = { naissance_lieu: "Lyon", adresse: "1 rue de l'Exemple 69000 Lyon", surface_privative: 14, irl: { trimestre: 3, annee: 2026, valeur: 148.06 }, dernier_loyer: { montant: 51000, verse_le: "2026-11-05" } };

/** Flux de mots, sans numéros de page ni coupures de lignes. */
const mots = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.startsWith("#") && !/^\s*\d+\/\d+\s*$/.test(l))
    .join("\n")
    .replace(/(\w)-\n\s*(\w)/g, "$1-$2")
    .split(/\s+/)
    .filter(Boolean);

describe("texte du bail (modèle Qalimo)", () => {
  it("reprend mot pour mot un bail Qalimo réel", () => {
    const attendu = mots(readFileSync("test/qalimo/bail-individuel-meuble-ancely.txt", "utf8"));
    const obtenu = mots(texteBrut(texteBail(b, bailleur, bien, FICHE_ANCELY, donnees)));
    const i = obtenu.findIndex((m, k) => m !== attendu[k]);
    expect(i === -1 ? null : { position: i, obtenu: obtenu.slice(i - 8, i + 8).join(" "), attendu: attendu.slice(i - 8, i + 8).join(" ") }).toBeNull();
    expect(obtenu.length).toBe(attendu.length);
  });

  it("variantes reprises des autres baux Qalimo : forfait, sans dernier loyer, hors zone réglementée", () => {
    const t = texteBrut(texteBail({ ...b, type_charges: "forfait", charges: 2000 }, bailleur, bien, { ...FICHE_ANCELY, zone_reglementee: false }, { ...donnees, dernier_loyer: null }));
    expect(t).toContain("Ce forfait de charges est fixé à la somme mensuelle de 20,00€.");
    expect(t).toContain("n'est pas situé dans une zone de loyer réglementé");
    expect(t).not.toContain("dernier loyer du précédent locataire");
    expect(t).not.toContain("régularisation annuelle");
  });

  it("refuse un bail incomplet en listant ce qui manque", () => {
    expect(() => verifierDonnees({ ...b, naissance: null }, { ...bailleur, naissance: null }, bien, null, {})).toThrow(/fiche du bien ancely.*naissance du bailleur.*naissance du locataire.*lieu de naissance.*adresse actuelle.*surface.*IRL/);
  });
});

describe("PDF du bail", () => {
  it("5 pages comme Qalimo, zones de signature sur la dernière page", async () => {
    const { bailPdf } = await import("../src/domain/bail-pdf.js");
    const lire = (s: string) => new Uint8Array(readFileSync(`assets/fonts/LiberationSerif-${s}.ttf`));
    const r = await bailPdf(texteBail(b, bailleur, bien, FICHE_ANCELY, donnees), { titre: "Bail", auteur: "Sylvain ROUQUIER" }, { regular: lire("Regular"), bold: lire("Bold"), italic: lire("Italic") });
    expect(r.pages).toBeGreaterThanOrEqual(4);
    expect(r.pages).toBeLessThanOrEqual(6);
    expect(r.signatures.bailleur.page).toBe(r.pages - 1);
    expect(r.signatures.locataire.x).toBeLessThan(r.signatures.bailleur.x);
    if (process.env.BAIL_PDF) (await import("node:fs")).writeFileSync(process.env.BAIL_PDF, r.pdf);
  });
});
