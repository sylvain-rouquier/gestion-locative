// Demandes de signature (LIFE-225) : création, invitations, code par mail, signature, scellement, rangement au coffre.
// MODE TEST : chaque mail (lien, code, exemplaire signé) part à la boîte immo de Sylvain (services/gmail.ts), jamais au
// locataire, tant que Sylvain n'a pas écrit la décision de mise en service.
import { Coffre, type Fichier } from "./coffre.js";
import type { PolicesTtf, ZoneSignature } from "./domain/bail-pdf.js";
import {
  CODE_ESSAIS_MAX,
  CODE_INTERVALLE_S,
  CODE_VALIDITE_MIN,
  CODES_MAX,
  DEMANDE_VALIDITE_JOURS,
  type Evenement,
  hashCode,
  masquerEmail,
  nouveauCode,
  nouveauJeton,
  preuvePdf,
  scellerPdf,
  sha256Hex,
} from "./domain/signature.js";

export class SignatureError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export type Role = "locataire" | "bailleur";
export interface Demande {
  id: string;
  fichier_id: string;
  bail_id: string | null;
  objet: string;
  sha256: string;
  statut: "en_cours" | "signe" | "annule" | "expire";
  expire_le: string;
  resultat_id: string | null;
  preuve_id: string | null;
  cree_le: string;
  mode: "test" | "reel";
}
export interface Signataire {
  id: string;
  signature_id: string;
  ordre: number;
  role: Role;
  nom: string;
  email: string;
  statut: "en_attente" | "invite" | "signe";
  code_hash: string | null;
  code_expire: string | null;
  code_essais: number;
  codes_envoyes: number;
  code_envoye_le: string | null;
  signe_le: string | null;
  ip: string | null;
  user_agent: string | null;
}

export type Envoyeur = (o: { pour: string; sujet: string; texte: string; pj?: { nom: string; pdf: Uint8Array } }) => Promise<string>;
export interface Contexte {
  coffre: D1Database;
  secret: string;
  origin: string;
  /** Mode test : tout vers la boîte immo. */
  envoyer: Envoyeur;
  /** Mode réel (demandes `mode = 'reel'`) : vers le signataire lui-même. Absent : refusé. */
  envoyerReel?: Envoyeur;
  polices: PolicesTtf;
}
export interface Client {
  ip: string | null;
  ua: string | null;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IMAGE_MAX = 400 * 1024;

export class Signatures {
  private readonly db: D1Database;
  constructor(private readonly c: Contexte) {
    this.db = c.coffre;
  }

  private async evenement(sid: string, qui: string | null, type: string, now: string, cl: Client = { ip: null, ua: null }, details: string | null = null) {
    await this.db
      .prepare("INSERT INTO signature_evenements (signature_id, signataire_id, at, type, ip, user_agent, details) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(sid, qui, now, type, cl.ip, cl.ua, details)
      .run();
  }

  async demande(id: string): Promise<Demande | null> {
    return (await this.db.prepare("SELECT * FROM signatures WHERE id = ?").bind(id).first<Demande>()) ?? null;
  }

  async signataires(sid: string): Promise<Signataire[]> {
    return (await this.db.prepare("SELECT * FROM signataires WHERE signature_id = ? ORDER BY ordre").bind(sid).all<Signataire>()).results;
  }

  async demandesDuBail(bailId: string): Promise<Demande[]> {
    return (await this.db.prepare("SELECT * FROM signatures WHERE bail_id = ? ORDER BY cree_le DESC").bind(bailId).all<Demande>()).results;
  }

  /** Crée la demande et invite le premier signataire. Le document doit être un PDF du coffre. */
  /** Envoyeur de la demande : réel seulement si la demande a été créée en mode réel. */
  private envoi(d: Demande): Envoyeur {
    if (d.mode !== "reel") return this.c.envoyer;
    if (!this.c.envoyerReel) throw new SignatureError("BAD_ARG", "envoi réel non configuré");
    return this.c.envoyerReel;
  }

  async creer(o: { fichier: Fichier; objet: string; signataires: { role: Role; nom: string; email: string }[]; mode?: "test" | "reel" }, now: Date): Promise<{ demande: Demande; signataires: Signataire[] }> {
    if (o.fichier.mime !== "application/pdf") throw new SignatureError("BAD_ARG", "seul un PDF se signe");
    if (!o.signataires.length) throw new SignatureError("BAD_ARG", "au moins un signataire");
    const roles = new Set<string>();
    for (const s of o.signataires) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email)) throw new SignatureError("BAD_ARG", `e-mail invalide pour ${s.nom}`);
      if (roles.has(s.role)) throw new SignatureError("BAD_ARG", `deux signataires « ${s.role} »`);
      roles.add(s.role);
    }
    const mode = o.mode ?? "test";
    if (mode === "reel" && !this.c.envoyerReel) throw new SignatureError("BAD_ARG", "envoi réel non configuré");
    const iso = now.toISOString();
    const deja = (await this.db.prepare("SELECT id FROM signatures WHERE fichier_id = ? AND statut = 'en_cours'").bind(o.fichier.id).first<{ id: string }>())?.id;
    if (deja) throw new SignatureError("EN_COURS", `une demande est déjà en cours pour ce document (${deja}) : l'annuler d'abord`);
    const id = `sig_${now.getTime().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const expire = new Date(now.getTime() + DEMANDE_VALIDITE_JOURS * 86_400_000).toISOString();
    const stmts = [
      this.db
        .prepare("INSERT INTO signatures (id, fichier_id, bail_id, objet, sha256, statut, expire_le, cree_le, maj_le, mode) VALUES (?, ?, ?, ?, ?, 'en_cours', ?, ?, ?, ?)")
        .bind(id, o.fichier.id, o.fichier.bail_id, o.objet, o.fichier.sha256, expire, iso, iso, mode),
      ...o.signataires.map((s, i) =>
        this.db
          .prepare("INSERT INTO signataires (id, signature_id, ordre, role, nom, email, statut) VALUES (?, ?, ?, ?, ?, ?, 'en_attente')")
          .bind(`${id}_${i + 1}`, id, i + 1, s.role, s.nom.trim(), s.email.trim().toLowerCase()),
      ),
    ];
    await this.db.batch(stmts);
    await this.evenement(id, null, "cree", iso, undefined, `${o.signataires.length} signataire(s), document ${o.fichier.nom_fichier}`);
    const premier = (await this.signataires(id))[0]!;
    await this.inviter(premier, now);
    return { demande: (await this.demande(id))!, signataires: await this.signataires(id) };
  }

  /** Nouveau lien pour un signataire (l'ancien cesse de marcher) et mail d'invitation. */
  async inviter(s: Signataire, now: Date, relance = false): Promise<void> {
    const d = (await this.demande(s.signature_id))!;
    const jeton = nouveauJeton();
    await this.db.prepare("UPDATE signataires SET jeton_hash = ?, statut = 'invite' WHERE id = ?").bind(await sha256Hex(jeton), s.id).run();
    const lien = `${this.c.origin}/signer/${jeton}`;
    await this.envoi(d)({
      pour: s.email,
      sujet: `Document à signer : ${d.objet}`,
      texte: [
        `Bonjour ${s.nom},`,
        "",
        `Voici ${d.objet.toLowerCase().startsWith("bail") ? "ton bail" : "le document"} à signer en ligne : ${lien}`,
        "",
        "Tu pourras le lire en entier, puis tu recevras un code par mail pour confirmer que c'est bien toi avant de signer.",
        `Le lien est personnel et marche jusqu'au ${d.expire_le.slice(8, 10)}/${d.expire_le.slice(5, 7)}/${d.expire_le.slice(0, 4)}.`,
        "",
        "Sylvain",
      ].join("\n"),
    });
    await this.evenement(s.signature_id, s.id, relance ? "relance" : "invite", now.toISOString(), undefined, s.email);
  }

  /** Signataire et demande d'un lien ; null si le lien est inconnu ou remplacé. */
  async parJeton(jeton: string, now: Date): Promise<{ demande: Demande; signataire: Signataire } | null> {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(jeton)) return null;
    const s = await this.db.prepare("SELECT * FROM signataires WHERE jeton_hash = ?").bind(await sha256Hex(jeton)).first<Signataire>();
    if (!s) return null;
    const d = (await this.demande(s.signature_id))!;
    if (d.statut === "en_cours" && d.expire_le < now.toISOString()) {
      await this.db.prepare("UPDATE signatures SET statut = 'expire', maj_le = ? WHERE id = ?").bind(now.toISOString(), d.id).run();
      d.statut = "expire";
    }
    return { demande: d, signataire: s };
  }

  private actif(d: Demande, s: Signataire): void {
    if (d.statut !== "en_cours") throw new SignatureError("FERMEE", d.statut === "signe" ? "ce document est déjà signé" : "cette demande de signature n'est plus ouverte");
    if (s.statut === "signe") throw new SignatureError("DEJA_SIGNE", "tu as déjà signé ce document");
    if (s.statut !== "invite") throw new SignatureError("PAS_ENCORE", "ce n'est pas encore ton tour de signer");
  }

  /** Document présenté, vérifié contre l'empreinte enregistrée à la création de la demande. */
  async document(d: Demande): Promise<{ fichier: Fichier; data: Uint8Array }> {
    const r = await new Coffre(this.db).lire(d.fichier_id);
    if (!r || r.fichier.sha256 !== d.sha256) throw new SignatureError("CORROMPU", "le document a changé depuis la demande");
    return r;
  }

  async ouvert(d: Demande, s: Signataire, now: Date, cl: Client): Promise<void> {
    await this.evenement(d.id, s.id, "ouvert", now.toISOString(), cl);
  }

  async envoyerCode(jeton: string, now: Date, cl: Client): Promise<{ email: string }> {
    const r = await this.parJeton(jeton, now);
    if (!r) throw new SignatureError("LIEN", "lien inconnu ou remplacé");
    const { demande: d, signataire: s } = r;
    this.actif(d, s);
    if (s.codes_envoyes >= CODES_MAX) throw new SignatureError("TROP", "trop de codes demandés : demande un nouveau lien à Sylvain");
    if (s.code_envoye_le && now.getTime() - Date.parse(s.code_envoye_le) < CODE_INTERVALLE_S * 1000)
      throw new SignatureError("ATTENDS", "un code vient de partir : attends une minute avant d'en demander un autre");
    const code = nouveauCode();
    const expire = new Date(now.getTime() + CODE_VALIDITE_MIN * 60_000).toISOString();
    await this.db
      .prepare("UPDATE signataires SET code_hash = ?, code_expire = ?, code_essais = 0, codes_envoyes = codes_envoyes + 1, code_envoye_le = ? WHERE id = ?")
      .bind(await hashCode(this.c.secret, s.id, code), expire, now.toISOString(), s.id)
      .run();
    await this.envoi(d)({
      pour: s.email,
      sujet: `Ton code de signature : ${code}`,
      texte: `Ton code pour signer « ${d.objet} » : ${code}\n\nIl marche ${CODE_VALIDITE_MIN} minutes. Ne le donne à personne.`,
    });
    await this.evenement(d.id, s.id, "code_envoye", now.toISOString(), cl, masquerEmail(s.email));
    return { email: masquerEmail(s.email) };
  }

  /** Vérifie le code, enregistre la signature, invite le suivant ou scelle le document. */
  async signer(jeton: string, o: { code: string; image: Uint8Array; consentement: boolean }, now: Date, cl: Client): Promise<{ termine: boolean }> {
    const r = await this.parJeton(jeton, now);
    if (!r) throw new SignatureError("LIEN", "lien inconnu ou remplacé");
    const { demande: d, signataire: s } = r;
    this.actif(d, s);
    if (!o.consentement) throw new SignatureError("CONSENTEMENT", "coche la case pour confirmer que tu as lu et que tu signes");
    if (o.image.length < 100 || o.image.length > IMAGE_MAX || PNG.some((b, i) => o.image[i] !== b)) throw new SignatureError("IMAGE", "dessine ta signature dans le cadre");
    if (!s.code_hash || !s.code_expire) throw new SignatureError("CODE", "demande d'abord ton code");
    if (s.code_essais >= CODE_ESSAIS_MAX) throw new SignatureError("CODE", "trop d'essais : demande un nouveau code");
    if (s.code_expire < now.toISOString()) throw new SignatureError("CODE", "code expiré : demande un nouveau code");
    if ((await hashCode(this.c.secret, s.id, o.code.trim())) !== s.code_hash) {
      await this.db.prepare("UPDATE signataires SET code_essais = code_essais + 1 WHERE id = ?").bind(s.id).run();
      await this.evenement(d.id, s.id, "code_faux", now.toISOString(), cl);
      throw new SignatureError("CODE", `code incorrect (${CODE_ESSAIS_MAX - s.code_essais - 1} essai(s) restant(s))`);
    }
    await this.document(d); // l'empreinte doit toujours correspondre
    const iso = now.toISOString();
    const res = (await this.db
      .prepare("UPDATE signataires SET statut = 'signe', signe_le = ?, ip = ?, user_agent = ?, image = ?, code_hash = NULL, jeton_hash = NULL WHERE id = ? AND statut = 'invite'")
      .bind(iso, cl.ip, cl.ua, o.image, s.id)
      .run()) as unknown as { meta?: { changes?: number }; changes?: number };
    if ((res.meta?.changes ?? res.changes) !== 1) throw new SignatureError("DEJA_SIGNE", "signature déjà enregistrée");
    await this.evenement(d.id, s.id, "signe", iso, cl, `consentement : oui · SHA-256 ${d.sha256}`);
    const suivant = (await this.signataires(d.id)).find((x) => x.statut === "en_attente");
    if (suivant) {
      // La signature est enregistrée : un mail qui échoue ne doit pas la faire paraître ratée (signature_relancer).
      await this.inviter(suivant, now).catch((e: Error) => this.evenement(d.id, suivant.id, "envoi_echec", iso, undefined, e.message));
      return { termine: false };
    }
    await this.sceller(d, now);
    return { termine: true };
  }

  async sceller(d: Demande, now: Date): Promise<{ resultat: Fichier; preuve: Fichier }> {
    const { fichier, data } = await this.document(d);
    const signes = (await this.db.prepare("SELECT * FROM signataires WHERE signature_id = ? ORDER BY ordre").bind(d.id).all<Signataire & { image: ArrayBuffer | number[] }>()).results;
    if (signes.some((s) => s.statut !== "signe")) throw new SignatureError("INCOMPLET", "tous les signataires n'ont pas signé");
    const iso = now.toISOString();
    await this.evenement(d.id, null, "scelle", iso);
    const evts = (await this.db.prepare("SELECT e.*, s.nom AS qui FROM signature_evenements e LEFT JOIN signataires s ON s.id = e.signataire_id WHERE e.signature_id = ? ORDER BY e.id").bind(d.id).all<Evenement>()).results;
    const zones = ((fichier.meta?.signatures ?? {}) as { locataire?: ZoneSignature; bailleur?: ZoneSignature });
    const ss = signes.map((s) => ({ role: s.role, nom: s.nom, email: s.email, signe_le: s.signe_le!, ip: s.ip, user_agent: s.user_agent, image: new Uint8Array(s.image as ArrayBuffer) }));
    const scelle = await scellerPdf(data, { demande_id: d.id, objet: d.objet, sha256_original: d.sha256, zones, signataires: ss, evenements: evts, scelle_le: iso }, this.c.polices);
    const shaScelle = await sha256Hex(scelle);
    const preuve = await preuvePdf({ demande_id: d.id, objet: d.objet, sha256_original: d.sha256, sha256_scelle: shaScelle, scelle_le: iso, signataires: ss }, this.c.polices);
    const coffre = new Coffre(this.db);
    const base = fichier.nom_fichier.replace(/\.pdf$/i, "").replace(/_v\d+$/, "");
    const estBail = fichier.type === "bail";
    const resultat = (
      await coffre.ajouter(
        { bail_id: fichier.bail_id, bien_id: fichier.bien_id, type: estBail ? "bail_signe" : fichier.type, nom_fichier: `${base}_signe.pdf`, mime: "application/pdf", data: scelle, date_document: iso.slice(0, 10), source: "signature", source_ref: d.id, note: `signé par ${ss.map((s) => s.nom).join(" et ")}`, meta: { demande: d.id, sha256_original: d.sha256 } },
        now,
      )
    ).fichier;
    const preuveF = (
      await coffre.ajouter(
        { bail_id: fichier.bail_id, bien_id: fichier.bien_id, type: "preuve_signature", nom_fichier: `${base}_preuve_signature.pdf`, mime: "application/pdf", data: preuve, date_document: iso.slice(0, 10), source: "signature", source_ref: d.id, note: `SHA-256 du PDF scellé : ${shaScelle}`, meta: { demande: d.id, sha256_scelle: shaScelle } },
        now,
      )
    ).fichier;
    await this.db.prepare("UPDATE signatures SET statut = 'signe', resultat_id = ?, preuve_id = ?, maj_le = ? WHERE id = ?").bind(resultat.id, preuveF.id, iso, d.id).run();
    for (const s of ss) {
      await this.envoi(d)({
        pour: s.email,
        sujet: `Document signé : ${d.objet}`,
        texte: `Bonjour ${s.nom},\n\nLe document « ${d.objet} » est signé par tout le monde. Ton exemplaire est en pièce jointe, avec le dossier de preuve en dernière page.\n\nEmpreinte SHA-256 de ce PDF : ${shaScelle}\n\nSylvain`,
          pj: { nom: resultat.nom_fichier, pdf: scelle },
        })
        .catch((e: Error) => this.evenement(d.id, null, "envoi_echec", iso, undefined, `${s.email} : ${e.message}`));
    }
    return { resultat, preuve: preuveF };
  }

  async annuler(id: string, motif: string, now: Date): Promise<void> {
    const d = await this.demande(id);
    if (!d) throw new SignatureError("NOT_FOUND", `demande ${id} introuvable`);
    if (d.statut !== "en_cours") throw new SignatureError("FERMEE", `demande déjà ${d.statut}`);
    await this.db.prepare("UPDATE signatures SET statut = 'annule', maj_le = ? WHERE id = ?").bind(now.toISOString(), id).run();
    await this.db.prepare("UPDATE signataires SET jeton_hash = NULL, code_hash = NULL WHERE signature_id = ? AND statut != 'signe'").bind(id).run();
    await this.evenement(id, null, "annule", now.toISOString(), undefined, motif);
  }

  async relancer(id: string, now: Date): Promise<Signataire> {
    const d = await this.demande(id);
    if (!d || d.statut !== "en_cours") throw new SignatureError("FERMEE", "demande introuvable ou fermée");
    const s = (await this.signataires(id)).find((x) => x.statut === "invite");
    if (!s) throw new SignatureError("FERMEE", "personne n'est en attente de signature");
    await this.inviter(s, now, true);
    return s;
  }

  async evenements(id: string): Promise<Evenement[]> {
    return (await this.db.prepare("SELECT e.at, e.type, s.nom AS qui, e.ip, e.details FROM signature_evenements e LEFT JOIN signataires s ON s.id = e.signataire_id WHERE e.signature_id = ? ORDER BY e.id").bind(id).all<Evenement>()).results;
  }
}

/** Service branché sur le Worker : mails de test vers la boîte immo, ou au vrai signataire pour une demande en mode réel. */
export async function signaturesDe(env: { COFFRE: D1Database; DOC_LINK_SECRET?: string } & import("./services/gmail.js").GmailEnv, origin: string): Promise<Signatures> {
  const { envoyerTest, envoyerSignature } = await import("./services/gmail.js");
  const { POLICES } = await import("./polices.js");
  if (!env.DOC_LINK_SECRET) throw new Error("DOC_LINK_SECRET manquant");
  return new Signatures({ coffre: env.COFFRE, secret: env.DOC_LINK_SECRET, origin, polices: POLICES, envoyer: (o) => envoyerTest(env, o), envoyerReel: (o) => envoyerSignature(env, o) });
}
