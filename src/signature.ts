// Demandes de signature (LIFE-225) : création, invitations, signature, scellement, certificat, rangement au coffre.
// Le lien personnel reçu par mail identifie le signataire ; il n'y a plus de code à saisir (LIFE-232).
// Demande en mode test (`essai`) : chaque mail part à la boîte immo de Sylvain (services/gmail.ts), jamais au locataire.
import { Coffre, type Fichier } from "./coffre.js";
import type { PolicesTtf, ZoneSignature } from "./domain/bail-pdf.js";
import { PDFDocument } from "pdf-lib";
import { certificatPdf, DEMANDE_VALIDITE_JOURS, type Evenement, nouveauJeton, scellerPdf, sha256Hex } from "./domain/signature.js";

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
  mode: string | null;
}

export interface Piece {
  nom: string;
  pdf: Uint8Array;
}
/** `html` : version mise en forme du même texte ; `pjs` : pièces jointes. */
export type Envoyeur = (o: { pour: string; sujet: string; texte: string; html?: string; pjs?: Piece[] }) => Promise<string>;

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Mail mis en forme : en-tête, paragraphes, bouton éventuel. Tout est en ligne (les messageries ignorent le reste). */
export function courriel(o: { titre: string; paragraphes: string[]; bouton?: { texte: string; lien: string }; pied?: string }): string {
  const p = (t: string, style = "margin:0 0 14px;font-size:15px;line-height:1.55;color:#1c2333") => `<p style="${style}">${esc(t)}</p>`;
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#eef0f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f4;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#294078;padding:30px 32px;text-align:center"><div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#c9d3ee;margin-bottom:10px">Signature électronique</div><div style="font-size:21px;line-height:1.35;font-weight:600;color:#ffffff">${esc(o.titre)}</div>${o.bouton ? `<div style="margin-top:22px"><a href="${esc(o.bouton.lien)}" style="display:inline-block;background:#ffc93c;color:#1c2333;font-size:15px;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:8px">${esc(o.bouton.texte)}</a></div>` : ""}</td></tr>
<tr><td style="padding:28px 32px 14px">${o.paragraphes.map((t) => p(t)).join("")}</td></tr>
${o.pied ? `<tr><td style="padding:0 32px 26px">${p(o.pied, "margin:0;font-size:12px;line-height:1.5;color:#6b7386")}</td></tr>` : ""}
</table></td></tr></table></body></html>`;
}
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
    const quoi = d.objet.toLowerCase().startsWith("bail") ? "ton bail" : "le document";
    const limite = `${d.expire_le.slice(8, 10)}/${d.expire_le.slice(5, 7)}/${d.expire_le.slice(0, 4)}`;
    await this.envoi(d)({
      pour: s.email,
      sujet: `Document à signer : ${d.objet}`,
      texte: [`Bonjour ${s.nom},`, "", `Voici ${quoi} à relire et à signer en ligne : ${lien}`, "", "Ça prend deux minutes : tu relis le document, tu cliques sur « Signer », puis sur « Terminer ».", `Le lien est personnel et marche jusqu'au ${limite}.`, "", "Sylvain"].join("\n"),
      html: courriel({
        titre: `Sylvain Rouquier t'a envoyé ${quoi === "ton bail" ? "ton bail" : "un document"} à relire et à signer`,
        bouton: { texte: "Relire le document", lien },
        paragraphes: [`Bonjour ${s.nom},`, `${d.objet}.`, "Ça prend deux minutes : tu relis le document, tu cliques sur « Signer », puis sur « Terminer ». Tu reçois ton exemplaire signé par mail dès que tout le monde a signé.", "Sylvain"],
        pied: `Ce lien est personnel, ne le transfère pas : il permet de signer à ta place. Il marche jusqu'au ${limite}. Si le bouton ne s'ouvre pas, copie cette adresse dans ton navigateur : ${lien}`,
      }),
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

  /** Signataires qui ont déjà signé, avec leur signature, pour les montrer dans le document au suivant. */
  async dejaSignes(sid: string): Promise<{ role: Role; nom: string; email: string; signe_le: string; image: Uint8Array }[]> {
    const r = (await this.db.prepare("SELECT role, nom, email, signe_le, image FROM signataires WHERE signature_id = ? AND statut = 'signe' ORDER BY ordre").bind(sid).all<{ role: Role; nom: string; email: string; signe_le: string; image: ArrayBuffer }>()).results;
    return r.map((x) => ({ ...x, image: new Uint8Array(x.image) }));
  }

  /** Enregistre la signature adoptée, invite le suivant ou scelle le document. */
  async signer(jeton: string, o: { image: Uint8Array; consentement: boolean; mode?: string }, now: Date, cl: Client): Promise<{ termine: boolean }> {
    const r = await this.parJeton(jeton, now);
    if (!r) throw new SignatureError("LIEN", "lien inconnu ou remplacé");
    const { demande: d, signataire: s } = r;
    this.actif(d, s);
    if (!o.consentement) throw new SignatureError("CONSENTEMENT", "accepte d'abord de signer électroniquement");
    if (o.image.length < 100 || o.image.length > IMAGE_MAX || PNG.some((b, i) => o.image[i] !== b)) throw new SignatureError("IMAGE", "adopte d'abord ta signature");
    const mode = o.mode === "dessin" ? "dessin" : "style";
    await this.document(d); // l'empreinte doit toujours correspondre
    const iso = now.toISOString();
    const res = (await this.db
      .prepare("UPDATE signataires SET statut = 'signe', signe_le = ?, ip = ?, user_agent = ?, image = ?, mode = ?, code_hash = NULL, jeton_hash = NULL WHERE id = ? AND statut = 'invite'")
      .bind(iso, cl.ip, cl.ua, o.image, mode, s.id)
      .run()) as unknown as { meta?: { changes?: number }; changes?: number };
    if ((res.meta?.changes ?? res.changes) !== 1) throw new SignatureError("DEJA_SIGNE", "signature déjà enregistrée");
    await this.evenement(d.id, s.id, "signe", iso, cl, `signature ${mode === "dessin" ? "dessinée" : "adoptée (style manuscrit)"} · SHA-256 ${d.sha256}`);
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
    const evts = (await this.db.prepare("SELECT e.*, s.nom AS qui FROM signature_evenements e LEFT JOIN signataires s ON s.id = e.signataire_id WHERE e.signature_id = ? ORDER BY e.id").bind(d.id).all<Evenement & { signataire_id: string | null }>()).results;
    const zones = ((fichier.meta?.signatures ?? {}) as { locataire?: ZoneSignature; bailleur?: ZoneSignature });
    const premier = (id: string, types: string[]) => evts.find((e) => e.signataire_id === id && types.includes(e.type))?.at ?? null;
    const ss = signes.map((s) => ({ role: s.role, nom: s.nom, email: s.email, signe_le: s.signe_le!, ip: s.ip, user_agent: s.user_agent, image: new Uint8Array(s.image as ArrayBuffer), mode: s.mode, envoye_le: premier(s.id, ["invite", "relance"]), ouvert_le: premier(s.id, ["ouvert"]) }));
    const scelle = await scellerPdf(data, { demande_id: d.id, sha256_original: d.sha256, zones, signataires: ss, scelle_le: iso }, this.c.polices);
    const shaScelle = await sha256Hex(scelle);
    const pages = (await PDFDocument.load(data)).getPageCount();
    const preuve = await certificatPdf({ demande_id: d.id, objet: d.objet, expediteur: "Sylvain Rouquier", pages, cree_le: d.cree_le, scelle_le: iso, sha256_original: d.sha256, sha256_scelle: shaScelle, signataires: ss, evenements: evts }, this.c.polices);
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
        { bail_id: fichier.bail_id, bien_id: fichier.bien_id, type: "preuve_signature", nom_fichier: `${base}_certificat_signature.pdf`, mime: "application/pdf", data: preuve, date_document: iso.slice(0, 10), source: "signature", source_ref: d.id, note: `SHA-256 du PDF scellé : ${shaScelle}`, meta: { demande: d.id, sha256_scelle: shaScelle } },
        now,
      )
    ).fichier;
    await this.db.prepare("UPDATE signatures SET statut = 'signe', resultat_id = ?, preuve_id = ?, maj_le = ? WHERE id = ?").bind(resultat.id, preuveF.id, iso, d.id).run();
    const pjs = [{ nom: resultat.nom_fichier, pdf: scelle }, { nom: preuveF.nom_fichier, pdf: preuve }];
    for (const s of ss) {
      await this.envoi(d)({
        pour: s.email,
        sujet: `Document signé : ${d.objet}`,
        texte: `Bonjour ${s.nom},\n\nLe document « ${d.objet} » est signé par tout le monde. Ton exemplaire est en pièce jointe, avec son certificat de signature.\n\nSylvain`,
        html: courriel({
          titre: "C'est signé par tout le monde",
          paragraphes: [`Bonjour ${s.nom},`, `${d.objet} : tout le monde a signé.`, "Ton exemplaire signé est en pièce jointe, avec son certificat de signature (qui a signé, quand, et l'empreinte du document). Garde les deux.", "Sylvain"],
          pied: `Enveloppe ${d.id}`,
        }),
        pjs,
      }).catch((e: Error) => this.evenement(d.id, null, "envoi_echec", iso, undefined, `${s.email} : ${e.message}`));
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
