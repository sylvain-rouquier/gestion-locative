// Arrivée d'un locataire (LIFE-245) : appels du mois d'entrée, rattrapage par le cycle, virement d'entrée ventilé.
import { describe, expect, it } from "vitest";
import { appelsAInscrire, solde, soldeDepot } from "../src/domain/calcul.js";
import { actionsDuJour, depotDansVirement, ecrituresDuVirement, type EnvoiFait, rapprocher } from "../src/domain/cycle.js";
import type { Ecriture } from "../src/domain/types.js";
import { TOOLS, type ToolCtx } from "../src/mcp/tools.js";
import { Store } from "../src/store.js";
import { fauxD1 } from "./faux-d1.js";
import { bail } from "./fixtures.js";

const e = (type: Ecriture["type"], montant: number, date: string, periode: string | null = null, o: Partial<Ecriture> = {}): Ecriture => ({
  bail_id: "b",
  date,
  type,
  montant,
  libelle: null,
  periode,
  source: "agent",
  source_id: null,
  ...o,
});
const assure = { assureur: "X", contrat: null, fin: "2027-12-01" };
const types = (a: { type: string; mois: string }[]) => a.map((x) => `${x.type} ${x.mois}`);

// Entrée le 4 (comme Loïc, ch. 5 Ancely) : 28 jours sur 31 en décembre.
const le4 = bail({ id: "ancely-ch5", bien_id: "ancely", chambre: 5, prenom: "Jean", nom: "TESTEUR", debut: "2026-12-04", fin: "2027-12-03", loyer_hc: 51000, charges: 6000, depot: 51000, assurance: assure });
// Entrée le 1er (comme Armaan, ch. 4 Ancely) : mois complet.
const le1 = bail({ id: "ancely-ch4", bien_id: "ancely", chambre: 4, prenom: "Paul", nom: "ESSAI", debut: "2026-12-01", fin: "2027-11-30", loyer_hc: 48000, charges: 6000, depot: 48000, assurance: assure });
const dg = (b: typeof le4) => e("appel_dg", -b.depot, b.debut, null, { bail_id: b.id });

describe("appels du mois d'entrée", () => {
  it("entrée le 4 : prorata 28/31, échéance à la date d'entrée", () => {
    const a = appelsAInscrire(le4, "2026-12");
    expect(a.map((x) => [x.type, x.montant, x.date, x.periode])).toEqual([
      ["appel_loyer", -46065, "2026-12-05", "2026-12"],
      ["appel_charge", -5419, "2026-12-05", "2026-12"],
    ]);
    expect(a[0]!.libelle).toBe("Prorata du 04/12 au 31/12 (28/31 j)");
  });
});

describe("le cycle rattrape un mois courant sans appel", () => {
  it("bail entré le 4 sans appel de décembre : avis de décembre", () => {
    expect(types(actionsDuJour(le4, [dg(le4)], [], "2026-12-05"))).toEqual(["avis 2026-12"]);
  });
  it("bail entré le 1er avec un avis seulement en aperçu (aucun envoi, aucun appel) : avis de décembre", () => {
    expect(types(actionsDuJour(le1, [dg(le1)], [], "2026-12-05"))).toEqual(["avis 2026-12"]);
  });
  it("avis déjà parti mais appels absents : appels inscrits, l'avis n'est pas renvoyé", () => {
    const fait: EnvoiFait = { bail_id: le1.id, type: "avis", mois: "2026-12", palier: 1, cree_le: "2026-11-25T05:30:00Z" };
    expect(types(actionsDuJour(le1, [dg(le1)], [fait], "2026-12-05"))).toEqual(["appels 2026-12"]);
  });
  it("appels déjà inscrits (bail_creer) : rien à rattraper", () => {
    expect(actionsDuJour(le4, [dg(le4), ...appelsAInscrire(le4, "2026-12")], [], "2026-12-05")).toEqual([]);
  });
  it("bail qui commence le mois prochain : rien ce mois-ci avant le 25", () => {
    expect(actionsDuJour(bail({ debut: "2027-01-04", fin: "2027-12-31", assurance: assure }), [], [], "2026-12-10")).toEqual([]);
  });
});

describe("virement d'entrée : dépôt + premier loyer", () => {
  const avecAppels = (b: typeof le4) => [dg(b), ...appelsAInscrire(b, b.debut.slice(0, 7))];
  const premier = 46065 + 5419; // prorata de décembre de le4
  const v = (montant: number, date = "2026-12-04", id = "q1") => ({ id, date, montant, libelle: "VIR JEAN TESTEUR" });

  it("un seul virement dépôt + prorata : ventilé en paiement_dg + paiement", () => {
    const ec = new Map([[le4.id, avecAppels(le4)]]);
    const r = rapprocher(v(51000 + premier), [le4], ec);
    expect(r).toEqual({ statut: "affecte", bail_id: le4.id, depot: 51000 });
    const ecs = ecrituresDuVirement(le4.id, v(51000 + premier), "qonto", 51000);
    expect(ecs.map((x) => [x.type, x.montant, x.source_id])).toEqual([
      ["paiement", premier, "q1"],
      ["paiement_dg", 51000, "q1#dg"],
    ]);
    const compte = [...avecAppels(le4), ...ecs];
    expect([solde(compte), soldeDepot(compte)]).toEqual([0, 0]);
  });

  it("entrée le 1er, appels du mois pas encore inscrits : le loyer attendu vient du bail", () => {
    expect(depotDansVirement(le1, [dg(le1)], v(48000 + 54000, "2026-11-28"))).toBe(48000);
  });

  it("en deux virements (loyer puis dépôt) : le second est le dépôt", () => {
    const ec = [...avecAppels(le4), e("paiement", premier, "2026-12-02", null, { bail_id: le4.id, source: "qonto", source_id: "q0" })];
    expect(depotDansVirement(le4, ec, v(51000))).toBe(51000);
    expect(ecrituresDuVirement(le4.id, v(51000), "qonto", 51000).map((x) => [x.type, x.montant, x.source_id])).toEqual([["paiement_dg", 51000, "q1"]]);
  });

  it("en deux virements dont le dernier est plus petit que le dépôt : le reste est reclassé, rien n'est supprimé", () => {
    const total = 51000 + premier;
    const ec = [...avecAppels(le4), e("paiement", 60000, "2026-12-02", null, { bail_id: le4.id, source: "qonto", source_id: "q0" })];
    const dernier = total - 60000; // 42 484 < 51 000
    expect(depotDansVirement(le4, ec, v(dernier))).toBe(51000);
    const ecs = ecrituresDuVirement(le4.id, v(dernier), "qonto", 51000);
    expect(ecs.map((x) => [x.type, x.montant, x.source])).toEqual([
      ["paiement_dg", dernier, "qonto"],
      ["paiement", -(51000 - dernier), "agent"],
      ["paiement_dg", 51000 - dernier, "agent"],
    ]);
    const compte = [...ec, ...ecs];
    expect([solde(compte), soldeDepot(compte)]).toEqual([0, 0]);
  });

  it("virement du loyer seul, dépôt déjà payé, ou bail ancien : simple paiement", () => {
    expect(depotDansVirement(le4, avecAppels(le4), v(premier))).toBe(0);
    expect(depotDansVirement(le4, [...avecAppels(le4), e("paiement_dg", 51000, "2026-12-01", null, { bail_id: le4.id })], v(51000 + premier))).toBe(0);
    expect(depotDansVirement(le4, avecAppels(le4), v(51000 + premier, "2027-03-05"))).toBe(0);
    expect(rapprocher(v(premier), [le4], new Map([[le4.id, avecAppels(le4)]]))).toEqual({ statut: "affecte", bail_id: le4.id });
  });
});

describe("bail_creer inscrit le dépôt et les appels du mois d'entrée", () => {
  it("compte du nouveau locataire : appel_dg + loyer et charges au prorata", async () => {
    const d1 = fauxD1("migrations", (db, f) => {
      if (f !== "0002_cycle.sql") return;
      db.exec(`INSERT INTO biens (id, nom, adresse, code_postal, ville, beneficiaire) VALUES ('ancely', 'Ancely', '15 allée d''Ancely', '31300', 'Toulouse', 'S')`);
      db.exec(`INSERT INTO chambres (bien_id, numero) VALUES ('ancely', 5)`);
    });
    const ctx = { env: { DB: d1 }, origin: "https://x", now: () => new Date("2026-12-03T10:00:00Z") } as unknown as ToolCtx;
    const outil = TOOLS.find((t) => t.name === "bail_creer")!;
    const r = (await outil.run({ bien: "ancely", chambre: 5, prenom: "Jean", nom: "Testeur", debut: "2026-12-04", loyer_hc: 510, charges: 60, depot: 510 }, ctx)) as { bail: { id: string }; appels_inscrits: unknown[] };
    expect(r.appels_inscrits).toHaveLength(2);
    const ec = await new Store(d1).ecritures(r.bail.id);
    expect(ec.map((x) => [x.type, x.montant, x.periode])).toEqual([
      ["appel_dg", -51000, null],
      ["appel_loyer", -46065, "2026-12"],
      ["appel_charge", -5419, "2026-12"],
    ]);
    expect([solde(ec), soldeDepot(ec)]).toEqual([-51484, -51000]);
  });
});
