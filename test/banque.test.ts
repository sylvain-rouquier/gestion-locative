// LIFE-227 : lecture directe des comptes par Enable Banking, bascule par bien, migration des écritures.
import { describe, expect, it } from "vitest";
import { sourceDuBien, sourceEcriture } from "../src/cycle.js";
import { creditDe, creditsBanque, jwtEnableBanking } from "../src/services/enablebanking.js";
import { type CompteBancaire, Store } from "../src/store.js";
import { fauxD1 } from "./faux-d1.js";

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const deB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function cles() {
  const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = b64(await crypto.subtle.exportKey("pkcs8", k.privateKey) as ArrayBuffer);
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return { pem, publique: k.publicKey };
}

const op = (o: Record<string, unknown>) => ({ credit_debit_indicator: "CRDT", status: "BOOK", entry_reference: "R1", booking_date: "2026-12-03", transaction_amount: { amount: "570.00", currency: "EUR" }, debtor: { name: "M DUPONT JEAN" }, remittance_information: ["LOYER DECEMBRE"], ...o });

describe("Enable Banking", () => {
  it("signe un JWT RS256 que la clé publique vérifie", async () => {
    const { pem, publique } = await cles();
    const jwt = await jwtEnableBanking("app-123", pem, 1_800_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(deB64url(h!)))).toEqual({ typ: "JWT", alg: "RS256", kid: "app-123" });
    expect(JSON.parse(new TextDecoder().decode(deB64url(p!)))).toEqual({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: 1_800_000_000, exp: 1_800_003_600 });
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publique, deB64url(s!) as Uint8Array<ArrayBuffer>, new TextEncoder().encode(`${h}.${p}`));
    expect(ok).toBe(true);
  });

  it("refuse une clé PKCS#1", async () => {
    await expect(jwtEnableBanking("a", "-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----")).rejects.toThrow(/PKCS#8/);
  });

  it("ne garde que les crédits comptabilisés", () => {
    expect(creditDe(op({}))).toEqual({ id: "eb:R1", date: "2026-12-03", montant: 57000, libelle: "M DUPONT JEAN — LOYER DECEMBRE" });
    expect(creditDe(op({ credit_debit_indicator: "DBIT" }))).toBeNull();
    expect(creditDe(op({ status: "PDNG" }))).toBeNull();
    expect(creditDe(op({ entry_reference: undefined, transaction_id: "T9" }))?.id).toBe("eb:T9");
    expect(creditDe(op({ entry_reference: undefined }))).toBeNull();
  });

  it("lit toutes les pages, avec date_from", async () => {
    const { pem } = await cles();
    const urls: string[] = [];
    const pages: Record<string, unknown>[] = [
      { transactions: [op({ entry_reference: "A" }), op({ entry_reference: "B", credit_debit_indicator: "DBIT" })], continuation_key: "k2" },
      { transactions: [op({ entry_reference: "C" })], continuation_key: null },
    ];
    const f = (async (url: string, init: RequestInit) => {
      urls.push(url);
      expect(String((init.headers as Record<string, string>).authorization)).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
      return new Response(JSON.stringify(pages[urls.length - 1]), { status: 200 });
    }) as unknown as typeof fetch;
    const c = await creditsBanque({ ENABLE_BANKING_APP_ID: "app", ENABLE_BANKING_KEY: pem }, "a275f881-0000", "2026-11-13", f);
    expect(c.map((x) => x.id)).toEqual(["eb:A", "eb:C"]);
    expect(urls[0]).toContain("/accounts/a275f881-0000/transactions?date_from=2026-11-13");
    expect(urls[1]).toContain("continuation_key=k2");
  });

  it("signale un accord expiré", async () => {
    const { pem } = await cles();
    const f = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await expect(creditsBanque({ ENABLE_BANKING_APP_ID: "app", ENABLE_BANKING_KEY: pem }, "u", "2026-11-01", f)).rejects.toThrow(/accord expiré/);
    await expect(creditsBanque({}, "u", "2026-11-01", f)).rejects.toThrow(/non configuré/);
  });
});

describe("source des virements par bien", () => {
  const compte = (cycle_depuis: string | null): CompteBancaire => ({ bien_id: "ancely", banque: "CE", account_uid: "u1", iban_fin: "6049", valide_jusqu_au: "2027-05-25", cycle_depuis, derniere_lecture: null, derniere_erreur: null, maj_le: "" });
  it("Qonto tant que la bascule n'est pas fixée ou pas atteinte", () => {
    expect(sourceDuBien(undefined, "2026-12-10", "2026-11-20")).toEqual({ source: "qonto", depuis: "2026-11-20" });
    expect(sourceDuBien(compte(null), "2026-12-10", "2026-11-20").source).toBe("qonto");
    expect(sourceDuBien(compte("2026-12-11"), "2026-12-10", "2026-11-20").source).toBe("qonto");
  });
  it("la banque à partir de la bascule, jamais avant elle", () => {
    expect(sourceDuBien(compte("2026-12-05"), "2026-12-10", "2026-11-20")).toEqual({ source: "banque", depuis: "2026-12-05", uid: "u1" });
    expect(sourceDuBien(compte("2026-10-01"), "2026-12-10", "2026-11-20")).toEqual({ source: "banque", depuis: "2026-11-20", uid: "u1" });
  });
  it("écriture marquée banque pour une opération Enable Banking", () => {
    expect(sourceEcriture("eb:R1")).toBe("banque");
    expect(sourceEcriture("8f1c-qonto")).toBe("qonto");
  });
});

describe("migration 0004", () => {
  it("garde les écritures existantes et accepte la source banque", async () => {
    const d1 = fauxD1("migrations", (db, f) => {
      if (f !== "0004_banque.sql") return;
      db.exec(`INSERT INTO biens (id, nom, adresse, code_postal, ville, beneficiaire) VALUES ('ancely', 'Ancely', '15 allée d''Ancely', '31300', 'Toulouse', 'S')`);
      db.exec(`INSERT INTO chambres (bien_id, numero) VALUES ('ancely', 5)`);
      db.exec(`INSERT INTO baux (id, bien_id, chambre, statut, prenom, nom, debut, fin, duree_mois, type, loyer_hc, charges, type_charges, depot, jour_echeance, maj_le)
               VALUES ('b1', 'ancely', 5, 'actif', 'Jean', 'TESTEUR', '2026-01-01', '2026-12-31', 12, 'meuble', 51000, 6000, 'provision', 51000, 5, 'x')`);
      db.exec(`INSERT INTO ecritures (bail_id, date, type, montant, periode, source, source_id, cree_le) VALUES ('b1', '2026-11-01', 'appel_loyer', -51000, '2026-11', 'agent', 'a1', 'x'), ('b1', '2026-11-05', 'paiement', 57000, NULL, 'qonto', 'q1', 'x')`);
    });
    const store = new Store(d1);
    const avant = await store.ecritures("b1");
    expect(avant.map((e) => [e.montant, e.source])).toEqual([[-51000, "agent"], [57000, "qonto"]]);
    const [id] = await store.ajouterEcritures([{ bail_id: "b1", date: "2026-12-03", type: "paiement", montant: 57000, libelle: "x", periode: null, source: "banque", source_id: "eb:R1" }], "x");
    expect(id).toBe(3);
    await expect(store.ajouterEcritures([{ bail_id: "b1", date: "2026-12-03", type: "paiement", montant: 57000, libelle: "x", periode: null, source: "banque", source_id: "eb:R1" }], "x")).rejects.toThrow();

    await store.lierCompte({ bien_id: "ancely", banque: "Caisse d'Epargne", account_uid: "a275f881-1", iban_fin: "6049", valide_jusqu_au: "2027-05-25", cycle_depuis: null }, "t1");
    await store.lierCompte({ bien_id: "ancely", banque: "Caisse d'Epargne", account_uid: "a275f881-1", iban_fin: "6049", valide_jusqu_au: "2027-05-25", cycle_depuis: "2026-12-05" }, "t2");
    await store.noterLectureCompte("ancely", null, "t3");
    await store.noterLectureCompte("ancely", "HTTP 401", "t4");
    const [c] = await store.comptesBancaires();
    expect(c).toMatchObject({ cycle_depuis: "2026-12-05", derniere_lecture: "t3", derniere_erreur: "HTTP 401", maj_le: "t2" });
  });
});
