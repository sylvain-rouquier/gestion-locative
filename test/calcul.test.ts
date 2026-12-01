// Calculs vérifiés contre les documents émis par Qalimo (novembre et décembre 2026).
import { describe, expect, it } from "vitest";
import { appelsAInscrire, avisEcheance, euros, MetierError, periodeDuBail, prorata, quittance, solde, soldeDepot } from "../src/domain/calcul.js";
import type { Ecriture } from "../src/domain/types.js";
import { bail } from "./fixtures.js";

const e = (type: Ecriture["type"], montant: number, date: string, periode: string | null = null, id?: number): Ecriture => ({
  id,
  bail_id: "x",
  date,
  type,
  montant,
  libelle: null,
  periode,
  source: "qalimo",
  source_id: null,
});

describe("prorata (règle Qalimo : centime le plus proche)", () => {
  it.each([
    [48000, 7, 31, 10839],
    [7000, 7, 31, 1581],
    [51000, 4, 31, 6581],
    [6000, 4, 31, 774],
    [48000, 23, 31, 35613],
  ])("%i × %i/%i = %i", (m, j, t, r) => expect(prorata(m, j, t)).toBe(r));
});

describe("période", () => {
  it("mois complet", () => expect(periodeDuBail(bail({ fin: "2027-08-31" }), "2026-11")).toMatchObject({ debut: "2026-11-01", fin: "2026-11-30", jours: 30, complet: true }));
  it("sortie le 7 (Maxence CRETE)", () => expect(periodeDuBail(bail({ fin: "2026-12-07" }), "2026-12")).toMatchObject({ jours: 7, jours_mois: 31, complet: false }));
  it("entrée en cours de mois", () => expect(periodeDuBail(bail({ debut: "2026-12-09", fin: "2027-08-31" }), "2026-12")).toMatchObject({ debut: "2026-12-09", jours: 23 }));
  it("hors bail", () => expect(() => periodeDuBail(bail(), "2026-11")).toThrow(MetierError));
});

describe("avis d'échéance", () => {
  const carlos = bail({ fin: "2027-08-31" });
  it("décembre, compte à jour : 445,00 € au 05/12 (comme Qalimo)", () => {
    const a = avisEcheance(carlos, [], "2026-12", "2026-11-28");
    expect(a.montants).toEqual({ loyer: 39000, charges: 5500, total: 44500 });
    expect(a.total_a_payer).toBe(44500);
    expect(a.date_echeance).toBe("2026-12-05");
    expect(a.source).toBe("bail");
  });
  it("novembre avec 12 € de dette reportée : 457,00 € (comme Qalimo)", () => {
    const ecr = [e("appel_divers", -1200, "2026-10-20", "2026-10"), e("appel_loyer", -39000, "2026-11-05", "2026-11"), e("appel_charge", -5500, "2026-11-05", "2026-11")];
    const a = avisEcheance(carlos, ecr, "2026-11", "2026-10-27");
    expect(a.solde_anterieur).toBe(-1200);
    expect(a.total_a_payer).toBe(45700);
    expect(a.source).toBe("compte");
  });
  it("avoir antérieur déduit, jamais de total négatif", () => {
    const a = avisEcheance(carlos, [e("paiement", 60000, "2026-11-30")], "2026-12", "2026-11-28");
    expect(a.solde_anterieur).toBe(60000);
    expect(a.total_a_payer).toBe(0);
  });
  it("prorata de sortie : Maxence 108,39 + 15,81 = 124,20 €", () => {
    const a = avisEcheance(bail({ loyer_hc: 48000, charges: 7000, fin: "2026-12-07" }), [], "2026-12", "2026-11-28");
    expect(a.montants).toEqual({ loyer: 10839, charges: 1581, total: 12420 });
  });
  it("prorata de sortie : Raphaël 65,81 + 7,74 = 73,55 €", () => {
    const a = avisEcheance(bail({ loyer_hc: 51000, charges: 6000, fin: "2026-12-04" }), [], "2026-12", "2026-11-26");
    expect(a.total_a_payer).toBe(7355);
  });
  it("entrée après le jour d'échéance : l'échéance est le jour d'entrée", () => {
    expect(avisEcheance(bail({ debut: "2026-12-09", fin: "2027-08-31" }), [], "2026-12", "2026-12-01").date_echeance).toBe("2026-12-09");
  });
});

describe("appels à inscrire", () => {
  it("mois complet : loyer et charges négatifs à l'échéance", () => {
    const a = appelsAInscrire(bail({ fin: "2027-08-31" }), "2026-12");
    expect(a.map((x) => [x.type, x.montant, x.date, x.periode])).toEqual([
      ["appel_loyer", -39000, "2026-12-05", "2026-12"],
      ["appel_charge", -5500, "2026-12-05", "2026-12"],
    ]);
  });
  it("prorata : libellé explicite, pas d'appel de charges nul", () => {
    const a = appelsAInscrire(bail({ charges: 0, fin: "2026-12-07" }), "2026-12");
    expect(a).toHaveLength(1);
    expect(a[0]!.libelle).toBe("Prorata du 01/12 au 07/12 (7/31 j)");
  });
});

describe("quittance", () => {
  const carlos = bail({ fin: "2027-08-31" });
  const appels = [e("appel_loyer", -39000, "2026-11-05", "2026-11", 1), e("appel_charge", -5500, "2026-11-05", "2026-11", 2)];
  it("payé en deux fois : date du paiement qui solde", () => {
    const q = quittance(carlos, [...appels, e("paiement", 20000, "2026-11-03", null, 3), e("paiement", 24500, "2026-11-06", null, 4)], "2026-11", "2026-11-07");
    expect(q.paye_le).toBe("2026-11-06");
    expect(q.montants.total).toBe(44500);
    expect(q.solde_au).toBe(0);
  });
  it("paiement partiel : pas de quittance", () => {
    expect(() => quittance(carlos, [...appels, e("paiement", 40000, "2026-11-03")], "2026-11", "2026-11-07")).toThrow(/il manque 45.00/);
  });
  it("sans appel inscrit : refus", () => {
    expect(() => quittance(carlos, [e("paiement", 44500, "2026-11-03")], "2026-11", "2026-11-07")).toThrow(MetierError);
  });
  it("le dépôt de garantie ne compte pas dans le solde des loyers", () => {
    const ecr = [...appels, e("paiement", 44500, "2026-11-03"), e("appel_dg", -39000, "2025-09-01"), e("paiement_dg", 39000, "2025-09-02")];
    expect(solde(ecr)).toBe(0);
    expect(soldeDepot(ecr)).toBe(0);
    expect(quittance(carlos, ecr, "2026-11", "2026-11-07").paye_le).toBe("2026-11-03");
  });
});

it("euros", () => {
  expect(euros(123456)).toBe("1 234,56 €");
  expect(euros(-1200)).toBe("-12,00 €");
  expect(euros(5)).toBe("0,05 €");
});
