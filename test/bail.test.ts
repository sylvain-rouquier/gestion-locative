import { describe, expect, it } from "vitest";
import { construireBail, finParDefaut } from "../src/domain/bail.js";
import { bail } from "./fixtures.js";

const base = { bien: "amouroux", chambre: 2, prenom: " Léa ", nom: "Dupont-Éluard", debut: "2026-12-15", loyer_hc: 40000, charges: 5500, depot: 40000 };

describe("création d'un bail", () => {
  it("valeurs par défaut, id et fin calculés", () => {
    const b = construireBail(base, [bail({ fin: "2026-12-14", statut: "preavis" })], [1, 2, 3, 4]);
    expect(b).toMatchObject({ id: "amouroux-ch2-2026-12-dupont-eluard", prenom: "Léa", nom: "DUPONT-ÉLUARD", fin: "2027-12-14", duree_mois: 12, type: "meuble", type_charges: "provision", jour_echeance: 5, statut: "actif" });
  });
  it("fin par défaut sur les mois courts", () => {
    expect(finParDefaut("2026-09-01", 12)).toBe("2027-08-31");
    expect(finParDefaut("2027-01-31", 1)).toBe("2027-03-02");
  });
  it("chambre encore occupée, chambre inconnue, doublon refusés", () => {
    expect(() => construireBail(base, [bail({ fin: "2027-08-31" })], [1, 2, 3, 4])).toThrow(/occupée jusqu.au 2027-08-31/);
    expect(construireBail(base, [bail()], [1, 2, 3, 4]).id).toBe("amouroux-ch2-2026-12-dupont-eluard");
    expect(() => construireBail(base, [bail({ fin: "2026-12-16" })], [1, 2, 3, 4])).toThrow(/occupée/);
    // passage de relais le même jour : le sortant finit le jour où l'entrant commence
    expect(construireBail(base, [bail({ fin: "2026-12-15", statut: "preavis" })], [1, 2, 3, 4]).debut).toBe("2026-12-15");
    expect(() => construireBail({ ...base, chambre: 9 }, [], [1, 2, 3, 4])).toThrow(/inconnue/);
    expect(() => construireBail(base, [bail({ id: "amouroux-ch2-2026-12-dupont-eluard", statut: "termine" })], [1, 2, 3, 4])).toThrow(/déjà créé/);
    expect(() => construireBail({ ...base, qalimo_tenant_id: 24747 }, [bail({ statut: "termine" })], [1, 2, 3, 4])).toThrow(/Qalimo/);
  });
  it("montants et dates incohérents refusés", () => {
    expect(() => construireBail({ ...base, loyer_hc: 0 }, [], [2])).toThrow();
    expect(() => construireBail({ ...base, fin: "2026-12-01" }, [], [2])).toThrow(/fin avant/);
    expect(() => construireBail({ ...base, jour_echeance: 30 }, [], [2])).toThrow(/jour_echeance/);
  });
});
