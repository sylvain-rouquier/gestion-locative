// Signature électronique maison (LIFE-225) : parcours complet sur un vrai bail généré, D1 simulé, mails capturés.
import { readFileSync, writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { Coffre } from "../src/coffre.js";
import { bailPdf } from "../src/domain/bail-pdf.js";
import { texteBail } from "../src/domain/bail-texte.js";
import { masquerEmail, nouveauCode, sha256Hex } from "../src/domain/signature.js";
import { Signatures } from "../src/signature.js";
import { FICHE_ANCELY } from "./fiche-ancely.js";
import { fauxD1 } from "./faux-d1.js";
import { bail } from "./fixtures.js";

const lire = (s: string) => new Uint8Array(readFileSync(`assets/fonts/LiberationSerif-${s}.ttf`));
const POLICES = { regular: lire("Regular"), bold: lire("Bold"), italic: lire("Italic"), script: new Uint8Array(readFileSync("assets/fonts/DancingScript-SemiBold.ttf")) };
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAYAAAD/Rn+7AAAAV0lEQVR4nO3UMQoAIAxD0d7/0iodtZIhQzLERfAtH4RUnbM+x8HkAcjmR5O4MdAq7ka3uL7VAchKHYDs+WanuH5TByDLzLCWmWEtM8OaPABZZoa1zAxrGyxDrd+SaQvfAAAAAElFTkSuQmCC"), (c) => c.charCodeAt(0));
const CL = { ip: "203.0.113.7", ua: "Mozilla/5.0 (test)" };

async function monter() {
  const db = fauxD1();
  const mails: { pour: string; sujet: string; texte: string; pj?: { nom: string; pdf: Uint8Array } }[] = [];
  const sig = new Signatures({ coffre: db, secret: "s3cret", origin: "https://gl.test", polices: POLICES, envoyer: async (m) => (mails.push(m), "id") });
  const b = bail({ id: "ancely-ch5-2026-12-testeur", bien_id: "ancely", chambre: 5, prenom: "Jean", nom: "TESTEUR", naissance: "2000-02-01", debut: "2026-12-04", fin: "2027-12-03", loyer_hc: 51000, charges: 6000, depot: 51000 });
  const r = await bailPdf(
    texteBail(b, { nom: "Sylvain ROUQUIER", adresse: "25 Rue de l'Aqueduc", code_postal: "31500", ville: "Toulouse", email: null, naissance: "1990-01-01", naissance_lieu: "Toulouse" }, { id: "ancely", nom: "", adresse: "15 Allée d'Ancely", code_postal: "31300", ville: "Toulouse", iban: "FR7600000000000000000000000", beneficiaire: "Sylvain ROUQUIER" }, FICHE_ANCELY, { naissance_lieu: "Lyon", adresse: "1 rue de l'Exemple 69000 Lyon", surface_privative: 14, irl: { trimestre: 3, annee: 2026, valeur: 148.06 }, dernier_loyer: null }),
    { titre: "Bail", auteur: "Sylvain ROUQUIER" },
    POLICES,
  );
  const coffre = new Coffre(db);
  const { fichier } = await coffre.ajouter({ bail_id: b.id, bien_id: "ancely", type: "bail", nom_fichier: "Bail_Jean_TESTEUR_v1.pdf", mime: "application/pdf", data: r.pdf, source: "gestion", meta: { signatures: r.signatures } }, new Date("2026-12-02T10:00:00Z"));
  return { db, mails, sig, fichier, coffre, pages: r.pages };
}
const jetonDe = (texte: string) => /\/signer\/([A-Za-z0-9_-]+)/.exec(texte)![1]!;
const codeDe = (sujet: string) => /(\d{6})/.exec(sujet)![1]!;

describe("signature électronique maison", () => {
  it("mode réel : liens et codes au vrai signataire ; mode test et anciennes demandes : boîte immo", async () => {
    const { db, mails, fichier } = await monter();
    const reels: { pour: string; sujet: string; texte: string }[] = [];
    const sig = new Signatures({ coffre: db, secret: "s3cret", origin: "https://gl.test", polices: POLICES, envoyer: async (m) => (mails.push(m), "id"), envoyerReel: async (m) => (reels.push(m), "id") });
    const t = new Date("2026-12-02T10:00:00Z");
    const s2 = [{ role: "bailleur" as const, nom: "Sylvain ROUQUIER", email: "bailleur@test.fr" }, { role: "locataire" as const, nom: "Jean TESTEUR", email: "jean@test.fr" }];
    const { demande } = await sig.creer({ fichier, objet: "Bail", signataires: s2, mode: "reel" }, t);
    expect(demande.mode).toBe("reel");
    await sig.envoyerCode(jetonDe(reels[0]!.texte), t, CL);
    expect(reels.map((m) => m.pour)).toEqual(["bailleur@test.fr", "bailleur@test.fr"]);
    expect(mails).toEqual([]);
    await sig.annuler(demande.id, "essai", t);
    const essai = await sig.creer({ fichier, objet: "Bail", signataires: s2 }, t);
    expect(essai.demande.mode).toBe("test");
    expect(mails).toHaveLength(1);
    expect(reels).toHaveLength(2);
    const sansReel = new Signatures({ coffre: db, secret: "s3cret", origin: "https://gl.test", polices: POLICES, envoyer: async () => "id" });
    await sig.annuler(essai.demande.id, "essai", t);
    await expect(sansReel.creer({ fichier, objet: "Bail", signataires: s2, mode: "reel" }, t)).rejects.toThrow(/non configuré/);
  });

  it("bailleur puis locataire : code par mail, PDF scellé et preuve au coffre, exemplaires envoyés", async () => {
    const { mails, sig, fichier, coffre, pages } = await monter();
    let t = new Date("2026-12-02T10:00:00Z");
    const { demande, signataires } = await sig.creer({ fichier, objet: "Bail de colocation, 15 Allée d'Ancely, chambre 5", signataires: [{ role: "bailleur", nom: "Sylvain ROUQUIER", email: "bailleur@test.fr" }, { role: "locataire", nom: "Jean TESTEUR", email: "jean@test.fr" }] }, t);
    expect(signataires.map((s) => s.statut)).toEqual(["invite", "en_attente"]);
    expect(mails.map((m) => m.pour)).toEqual(["bailleur@test.fr"]);
    const j1 = jetonDe(mails[0]!.texte);

    // le locataire n'a pas encore de lien ; le bailleur demande son code
    await sig.envoyerCode(j1, t, CL);
    await expect(sig.envoyerCode(j1, new Date(t.getTime() + 10_000), CL)).rejects.toThrow(/attends une minute/);
    const c1 = codeDe(mails[1]!.sujet);
    await expect(sig.signer(j1, { code: c1 === "000000" ? "111111" : "000000", image: PNG, consentement: true }, t, CL)).rejects.toThrow(/incorrect.*4 essai/);
    await expect(sig.signer(j1, { code: c1, image: PNG, consentement: false }, t, CL)).rejects.toThrow(/coche/);
    t = new Date(t.getTime() + 60_000);
    expect(await sig.signer(j1, { code: c1, image: PNG, consentement: true }, t, CL)).toEqual({ termine: false });
    expect(await sig.parJeton(j1, t)).toBeNull(); // le lien du bailleur ne sert plus
    expect(mails[2]!.pour).toBe("jean@test.fr");

    const j2 = jetonDe(mails[2]!.texte);
    await sig.envoyerCode(j2, t, CL);
    const c2 = codeDe(mails[3]!.sujet);
    t = new Date(t.getTime() + 5 * 60_000);
    expect(await sig.signer(j2, { code: c2, image: PNG, consentement: true }, t, { ip: "198.51.100.2", ua: "Safari" })).toEqual({ termine: true });

    const d = (await sig.demande(demande.id))!;
    expect(d.statut).toBe("signe");
    const signe = (await coffre.lire(d.resultat_id!))!;
    expect(signe.fichier).toMatchObject({ type: "bail_signe", source: "signature", nom_fichier: "Bail_Jean_TESTEUR_signe.pdf" });
    if (process.env.APERCU) writeFileSync(process.env.APERCU, signe.data);
    const pdf = await PDFDocument.load(signe.data);
    expect(pdf.getPageCount()).toBeGreaterThan(pages); // dossier de preuve ajouté
    const preuve = (await coffre.lire(d.preuve_id!))!;
    expect(preuve.fichier.note).toContain(await sha256Hex(signe.data));
    const envois = mails.slice(4);
    expect(envois.map((m) => m.pour).sort()).toEqual(["bailleur@test.fr", "jean@test.fr"]);
    expect(envois.every((m) => m.pj && m.texte.includes(preuve.fichier.meta!.sha256_scelle as string))).toBe(true);
    if (process.env.SCELLE_PDF) (await import("node:fs")).writeFileSync(process.env.SCELLE_PDF, signe.data);
    expect((await sig.evenements(d.id)).map((e) => e.type)).toEqual(["cree", "invite", "code_envoye", "code_faux", "signe", "invite", "code_envoye", "signe", "scelle"]);
  });

  it("code expiré, trop d'essais, demande annulée", async () => {
    const { mails, sig, fichier } = await monter();
    const t = new Date("2026-12-02T10:00:00Z");
    const { demande } = await sig.creer({ fichier, objet: "Bail", signataires: [{ role: "locataire", nom: "Jean", email: "jean@test.fr" }] }, t);
    const j = jetonDe(mails[0]!.texte);
    await sig.envoyerCode(j, t, CL);
    const c = codeDe(mails[1]!.sujet);
    await expect(sig.signer(j, { code: c, image: PNG, consentement: true }, new Date(t.getTime() + 11 * 60_000), CL)).rejects.toThrow(/expiré/);
    for (let i = 0; i < 5; i++) await sig.signer(j, { code: "x", image: PNG, consentement: true }, t, CL).catch(() => undefined);
    await expect(sig.signer(j, { code: c, image: PNG, consentement: true }, t, CL)).rejects.toThrow(/trop d'essais/);
    await expect(sig.creer({ fichier, objet: "Bail", signataires: [{ role: "locataire", nom: "Jean", email: "jean@test.fr" }] }, t)).rejects.toThrow(/déjà en cours/);
    await sig.annuler(demande.id, "essai", t);
    expect(await sig.parJeton(j, t)).toBeNull();
  });

  it("refuse un document modifié depuis la demande", async () => {
    const { db, mails, sig, fichier } = await monter();
    const t = new Date("2026-12-02T10:00:00Z");
    await sig.creer({ fichier, objet: "Bail", signataires: [{ role: "locataire", nom: "Jean", email: "jean@test.fr" }] }, t);
    (db as unknown as { _db: { prepare(s: string): { run(...v: unknown[]): unknown } } })._db.prepare("UPDATE morceaux SET data = ? WHERE fichier_id = ?").run(new Uint8Array([1, 2, 3]), fichier.id);
    const j = jetonDe(mails[0]!.texte);
    await sig.envoyerCode(j, t, CL);
    await expect(sig.signer(j, { code: codeDe(mails[1]!.sujet), image: PNG, consentement: true }, t, CL)).rejects.toThrow();
  });

  it("codes sans biais apparent, e-mail masqué", () => {
    const codes = Array.from({ length: 2000 }, nouveauCode);
    expect(codes.every((c) => /^\d{6}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(1990);
    expect(masquerEmail("jean.testeur@gmail.com")).toBe("je••••••••••@gmail.com");
  });
});
