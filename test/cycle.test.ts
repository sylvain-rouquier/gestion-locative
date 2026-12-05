import { describe, expect, it } from "vitest";
import { actionsDuJour, type EnvoiFait, moisSuivant, rapprocher } from "../src/domain/cycle.js";
import type { Ecriture } from "../src/domain/types.js";
import { mailQuittance } from "../src/domain/messages.js";
import { mime } from "../src/services/gmail.js";
import { bail } from "./fixtures.js";

const e = (type: Ecriture["type"], montant: number, date: string, periode: string | null = null, o: Partial<Ecriture> = {}): Ecriture => ({
  bail_id: "b",
  date,
  type,
  montant,
  libelle: null,
  periode,
  source: "qalimo",
  source_id: null,
  ...o,
});
const assure = { assureur: "X", contrat: null, fin: "2027-09-01" };
const carlos = bail({ fin: "2027-08-31", assurance: assure });
const dec = [e("appel_loyer", -39000, "2026-12-05", "2026-12"), e("appel_charge", -5500, "2026-12-05", "2026-12")];
const types = (a: { type: string; mois: string }[]) => a.map((x) => `${x.type} ${x.mois}`);

describe("actions du jour", () => {
  it("avis du mois suivant à partir du 25, une seule fois", () => {
    expect(types(actionsDuJour(carlos, dec, [], "2026-12-24")).filter((t) => t.startsWith("avis"))).toEqual([]);
    expect(types(actionsDuJour(carlos, dec, [], "2026-12-25"))).toContain("avis 2027-01");
    const fait: EnvoiFait = { bail_id: carlos.id, type: "avis", mois: "2027-01", palier: 1, cree_le: "2026-12-25T05:30:00Z" };
    expect(types(actionsDuJour(carlos, dec, [fait], "2026-12-26"))).not.toContain("avis 2027-01");
  });
  it("pas d'avis pour un mois hors bail (sortie le 7)", () => {
    expect(types(actionsDuJour(bail({ fin: "2026-12-07", assurance: assure, statut: "preavis" }), dec, [], "2026-12-26"))).not.toContain("avis 2027-01");
  });
  it("quittance quand le mois est soldé", () => {
    expect(types(actionsDuJour(carlos, [...dec, e("paiement", 44500, "2026-12-04")], [], "2026-12-04"))).toEqual(["quittance 2026-12"]);
  });
  it("relance à J+11 seulement, puis alerte à J+21", () => {
    expect(actionsDuJour(carlos, dec, [], "2026-12-15")).toEqual([]);
    expect(actionsDuJour(carlos, dec, [], "2026-12-16")).toEqual([{ bail_id: carlos.id, type: "relance_loyer", mois: "2026-12", palier: 1, manque: 44500 }]);
    expect(types(actionsDuJour(carlos, [...dec, e("paiement", 20000, "2026-12-10")], [], "2026-12-26"))).toEqual(["alerte_loyer 2026-12", "avis 2027-01"].reverse());
  });
  it("rien pour les mois d'avant le cycle (Qalimo s'en occupait)", () => {
    expect(actionsDuJour(carlos, [e("appel_loyer", -39000, "2026-11-05", "2026-11"), ...dec, e("paiement", 44500, "2026-12-01")], [{ bail_id: carlos.id, type: "quittance", mois: "2026-12", palier: 1, cree_le: "2026-12-01T05:30:00Z" }], "2026-12-02")).toEqual([]);
  });
  it("assurance absente : rappel tous les 14 jours", () => {
    const b = bail({ fin: "2027-08-31", assurance: null });
    expect(types(actionsDuJour(b, dec, [], "2026-12-02"))).toEqual(["relance_assurance 2026-12"]);
    const fait: EnvoiFait = { bail_id: b.id, type: "relance_assurance", mois: "2026-12", palier: 1, cree_le: "2026-12-02T05:30:00Z" };
    expect(actionsDuJour(b, dec, [fait], "2026-12-15")).toEqual([]);
    expect(actionsDuJour(b, dec, [fait], "2026-12-16")).toEqual([{ bail_id: b.id, type: "relance_loyer", mois: "2026-12", palier: 1, manque: 44500 }, { bail_id: b.id, type: "relance_assurance", mois: "2026-12", palier: 2 }]);
  });
  it("pas de rappel d'assurance à un locataire en préavis", () => expect(actionsDuJour(bail({ statut: "preavis", fin: "2026-12-07", assurance: null }), dec, [], "2026-12-02")).toEqual([]));
  it("bail terminé : rien", () => expect(actionsDuJour(bail({ statut: "termine", assurance: null }), dec, [], "2026-12-16")).toEqual([]));
  it("mois suivant", () => expect([moisSuivant("2026-12"), moisSuivant("2027-01")]).toEqual(["2027-01", "2027-02"]));
});

describe("rapprochement des virements (libellés réels de novembre 2026)", () => {
  const causses = [
    bail({ id: "eddy", bien_id: "causses", prenom: "Eddy", nom: "CHEVALIER" }),
    bail({ id: "etienne", bien_id: "causses", prenom: "Etienne", nom: "NOEL" }),
    bail({ id: "maxence", bien_id: "causses", prenom: "Maxence", nom: "CRETE", statut: "preavis" }),
    bail({ id: "noe", bien_id: "causses", prenom: "Noe", nom: "MUNOZ", statut: "preavis" }),
    bail({ id: "enrico", bien_id: "causses", prenom: "Enrico", nom: "PASCALE" }),
  ];
  const v = (libelle: string, montant = 55000, date = "2026-11-10") => ({ id: libelle, date, montant, libelle });
  it.each([
    ["INST MONSIEUR CHEVALIER EDDY", "eddy"],
    ["Virement de Maxence CRETE", "maxence"],
    ["NOEL", "etienne"],
    ["INST NOE FERNANDO MUNOZ", "noe"],
    ["INST PASCALE GIUSEPPE CANDOT", "enrico"],
  ])("%s → %s", (lib, id) => expect(rapprocher(v(lib), causses, new Map())).toEqual({ statut: "affecte", bail_id: id }));
  it("remise bancaire et virement de Sylvain ignorés", () => {
    expect(rapprocher(v("REM OFFRE INITIAL", 685), causses, new Map()).statut).toBe("ignore");
    expect(rapprocher(v("INST ROUQUIER SYLVAIN"), causses, new Map()).statut).toBe("ignore");
  });
  it("inconnu : à attribuer par Sylvain", () => expect(rapprocher(v("Vacances Vietnam", 1400), causses, new Map())).toMatchObject({ statut: "a_affecter" }));
  it("déjà au compte (importé de Qalimo) : pas de doublon", () => {
    const ec = new Map([["eddy", [e("paiement", 55000, "2026-11-10", null, { id: 7 })]]]);
    expect(rapprocher(v("INST MONSIEUR CHEVALIER EDDY"), causses, ec)).toEqual({ statut: "deja_au_compte", bail_id: "eddy", ecriture_id: 7 });
  });
  it("bascule Qonto → banque : le virement déjà inscrit depuis Qonto n'est pas doublé ; deux virements de la même source restent distincts", () => {
    const parQonto = new Map([["eddy", [e("paiement", 55000, "2026-12-01", null, { id: 9, source: "qonto", source_id: "q-123" })]]]);
    const vb = { id: "eb:R1", date: "2026-12-02", montant: 55000, libelle: "VIR INST MONSIEUR CHEVALIER EDDY" };
    expect(rapprocher(vb, causses, parQonto)).toEqual({ statut: "deja_au_compte", bail_id: "eddy", ecriture_id: 9 });
    expect(rapprocher({ ...vb, id: "q-456" }, causses, parQonto)).toEqual({ statut: "affecte", bail_id: "eddy" });
    const parBanque = new Map([["eddy", [e("paiement", 55000, "2026-12-01", null, { id: 10, source: "banque", source_id: "eb:R0" })]]]);
    expect(rapprocher(vb, causses, parBanque)).toEqual({ statut: "affecte", bail_id: "eddy" });
  });
});

it("virement loyer + dépôt coupé en deux par Qalimo (Onik, 434,50 €) : pas de doublon", () => {
  const onik = bail({ id: "onik", bien_id: "amouroux", prenom: "Onik", nom: "MAJUNJYAN" });
  const ec = new Map([["onik", [e("paiement", 4450, "2026-11-30", null, { id: 1 }), e("paiement_dg", 39000, "2026-11-30", null, { id: 2 })]]]);
  expect(rapprocher({ id: "q", date: "2026-11-30", montant: 43450, libelle: "INST M. ONIK MAJUNJYAN" }, [onik], ec)).toMatchObject({ statut: "deja_au_compte", bail_id: "onik" });
});

it("mail de test : MIME avec PDF joint, sujet encodé", () => {
  const m = mime({ a: "x@y.z", sujet: "Ta quittance de décembre", texte: "Salut", pj: { nom: "Q.pdf", pdf: new Uint8Array([37, 80, 68, 70]) } });
  expect(m).toContain("To: x@y.z");
  expect(m).toContain("Subject: =?UTF-8?B?");
  expect(m).toContain('filename="Q.pdf"');
  expect(m).toContain("JVBERg==");
});

it("on salue par le premier prénom", () => expect(mailQuittance(bail({ prenom: "Armaan Anil" }), "2026-12").texte.startsWith("Salut Armaan,")).toBe(true));
