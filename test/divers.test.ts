import { describe, expect, it } from "vitest";
import { lienSigne, lienValide } from "../src/mcp/liens.js";
import { nomFichier, pdfAvis, pdfQuittance } from "../src/domain/pdf.js";
import { avisEcheance, quittance } from "../src/domain/calcul.js";
import { trouverBail } from "../src/domain/recherche.js";
import { bail } from "./fixtures.js";

const env = { DOC_LINK_SECRET: "test-secret" };
const bien = { id: "amouroux", nom: "Amouroux", adresse: "20 Chemin Amouroux", code_postal: "31500", ville: "Toulouse", iban: "FR7600000000000000000000000", beneficiaire: "Rouquier" };
const bailleur = { nom: "Sylvain ROUQUIER", adresse: "25 Rue de l'Aqueduc", code_postal: "31500", ville: "Toulouse", email: null };

describe("liens signés", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  it("valide, puis refusé si modifié ou expiré", async () => {
    const url = new URL(await lienSigne({ env, origin: "https://x.dev", now: () => now }, "doc-1"));
    const exp = url.searchParams.get("exp");
    const sig = url.searchParams.get("sig");
    const t = now.getTime() / 1000;
    expect(await lienValide(env, "doc-1", exp, sig, t)).toBe(true);
    expect(await lienValide(env, "doc-2", exp, sig, t)).toBe(false);
    expect(await lienValide(env, "doc-1", String(Number(exp) + 1), sig, t)).toBe(false);
    expect(await lienValide(env, "doc-1", exp, sig, t + 8 * 86400)).toBe(false);
    expect(await lienValide(env, "doc-1", null, sig, t)).toBe(false);
  });
});

describe("recherche d'un bail", () => {
  const baux = [
    bail({ id: "causses-ch1-2025-09-crete", bien_id: "causses", chambre: 1, prenom: "Maxence", nom: "CRETE", statut: "preavis", qalimo_tenant_id: 25118 }),
    bail({ id: "causses-ch1-2026-12-dupont", bien_id: "causses", chambre: 1, prenom: "Léa", nom: "DUPONT", statut: "termine", qalimo_tenant_id: 1 }),
    bail({ id: "ancely-ch3-2025-09-noel", bien_id: "ancely", chambre: 3, prenom: "Étienne", nom: "NOËL", qalimo_tenant_id: 25531 }),
  ];
  it("par id Qalimo, nom sans accent, « causses 1 »", () => {
    expect(trouverBail(baux, "25531").nom).toBe("NOËL");
    expect(trouverBail(baux, "etienne noel").id).toBe("ancely-ch3-2025-09-noel");
    expect(trouverBail(baux, "causses 1").prenom).toBe("Maxence");
  });
  it("inconnu", () => expect(() => trouverBail(baux, "personne")).toThrow(/aucun bail/));
});

describe("PDF", () => {
  const b = bail({ fin: "2027-08-31" });
  it("avis et quittance : PDF valides", async () => {
    const avis = await pdfAvis(avisEcheance(b, [], "2026-12", "2026-11-28"), b, bien, bailleur);
    expect(new TextDecoder().decode(avis.slice(0, 5))).toBe("%PDF-");
    const ecr = [
      { bail_id: b.id, date: "2026-12-05", type: "appel_loyer" as const, montant: -39000, libelle: null, periode: "2026-12", source: "agent" as const, source_id: null },
      { bail_id: b.id, date: "2026-12-03", type: "paiement" as const, montant: 39000, libelle: null, periode: null, source: "qonto" as const, source_id: "t1" },
    ];
    const q = await pdfQuittance(quittance(b, ecr, "2026-12", "2026-12-04"), b, bien, bailleur);
    expect(q.length).toBeGreaterThan(1000);
  });
  it("nom de fichier", () => {
    expect(nomFichier("quittance", "2026-11", b)).toBe("Quittance_11-2026_Carlos-Andres_SAENZ-BLANCO.pdf");
    expect(nomFichier("avis", "2026-12", b)).toBe("Avis-echeance_12-2026_Carlos-Andres_SAENZ-BLANCO.pdf");
  });
});
