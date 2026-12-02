// Coffre des documents (LIFE-226) : découpe en morceaux de 1 Mo, recollage vérifié par l'empreinte, dédoublonnage.
// D1 est simulé par node:sqlite avec les vraies migrations du coffre.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { Coffre, CoffreError, decouper, MORCEAUX_PAR_BATCH, recoller, sha256Hex, TAILLE_MORCEAU, verifier } from "../src/coffre.js";
import { lienSigne, lienValide } from "../src/mcp/liens.js";
import { fauxD1 } from "./faux-d1.js";

const octets = (n: number, graine = 7) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * graine + 13) % 251;
  return b;
};
const base = { bail_id: "b1", bien_id: "causses", type: "identite" as const, nom_fichier: "passeport.pdf", source: "drive" as const };

describe("découpe", () => {
  it("coupe en morceaux de 1 Mo et recolle à l'identique", async () => {
    const data = octets(TAILLE_MORCEAU * 2 + 5);
    const parts = decouper(data);
    expect(parts.map((p) => p.length)).toEqual([TAILLE_MORCEAU, TAILLE_MORCEAU, 5]);
    expect(await sha256Hex(recoller(parts))).toBe(await sha256Hex(data));
  });

  it("refuse un fichier vide, un type inconnu ou sans rattachement", () => {
    expect(() => verifier({ ...base, data: new Uint8Array() })).toThrow(CoffreError);
    expect(() => verifier({ ...base, type: "photo" as never, data: octets(3) })).toThrow(/type de document inconnu/);
    expect(() => verifier({ ...base, bail_id: null, bien_id: null, data: octets(3) })).toThrow(/rattaché/);
  });
});

describe("Coffre", () => {
  it("range, relit, dédoublonne et liste", async () => {
    const coffre = new Coffre(fauxD1());
    const data = octets(TAILLE_MORCEAU + 100);
    const now = new Date("2026-12-02T10:00:00Z");
    const a = await coffre.ajouter({ ...base, data, date_document: "2026-09-01" }, now);
    expect(a.deja).toBe(false);
    expect(a.fichier.morceaux).toBe(2);
    expect(a.fichier.mime).toBe("application/pdf");

    const b = await coffre.ajouter({ ...base, nom_fichier: "copie.pdf", data }, now);
    expect(b).toEqual({ fichier: a.fichier, deja: true });

    const lu = await coffre.lire(a.fichier.id);
    expect(lu!.data).toEqual(data);

    await coffre.ajouter({ ...base, bail_id: null, type: "autre", nom_fichier: "dpe.pdf", data: octets(10, 3) }, now);
    expect((await coffre.lister({ bail_id: "b1" })).map((f) => f.nom_fichier)).toEqual(["passeport.pdf"]);
    expect((await coffre.lister({ bien_id: "causses" })).length).toBe(2);
    expect(await coffre.volume()).toEqual({ fichiers: 2, octets: TAILLE_MORCEAU + 110 });
    expect(await coffre.lire("inconnu")).toBeNull();
  });

  it("gros fichier : batchs de quelques morceaux, transit vidé, contenu identique", async () => {
    const d1 = fauxD1();
    const tailles: number[] = [];
    const batch = d1.batch.bind(d1);
    (d1 as unknown as { batch: typeof d1.batch }).batch = (async (s: D1PreparedStatement[]) => (tailles.push(s.length), batch(s))) as typeof d1.batch;
    const coffre = new Coffre(d1);
    const data = octets(TAILLE_MORCEAU * 9 + 3);
    const { fichier } = await coffre.ajouter({ ...base, data }, new Date("2026-12-02T10:00:00Z"));
    expect(fichier.morceaux).toBe(10);
    expect(Math.max(...tailles)).toBeLessThanOrEqual(MORCEAUX_PAR_BATCH);
    expect(await sha256Hex((await coffre.lire(fichier.id))!.data)).toBe(await sha256Hex(data));
    const db = (d1 as unknown as { _db: DatabaseSync })._db;
    expect(db.prepare("SELECT COUNT(*) AS n FROM morceaux_attente").get()).toEqual({ n: 0 });
  });

  it("signale un fichier abîmé au lieu de rendre un contenu faux", async () => {
    const d1 = fauxD1();
    const coffre = new Coffre(d1);
    const { fichier } = await coffre.ajouter({ ...base, data: octets(50) }, new Date());
    (d1 as unknown as { _db: DatabaseSync })._db.prepare("UPDATE morceaux SET data = ? WHERE fichier_id = ?").run(octets(50, 5), fichier.id);
    await expect(coffre.lire(fichier.id)).rejects.toThrow(/empreinte/);
  });
});

describe("liens du coffre", () => {
  it("un lien de fichier ne s'ouvre que sur /fichiers, et l'inverse", async () => {
    const ctx = { env: { DOC_LINK_SECRET: "s" }, origin: "https://x", now: () => new Date(0) };
    const u = new URL(await lienSigne(ctx, "f_1", "fichiers"));
    expect(u.pathname).toBe("/fichiers/f_1");
    const [exp, sig] = [u.searchParams.get("exp"), u.searchParams.get("sig")];
    expect(await lienValide(ctx.env, "f_1", exp, sig, 0, "fichiers")).toBe(true);
    expect(await lienValide(ctx.env, "f_1", exp, sig, 0, "docs")).toBe(false);
  });
});
