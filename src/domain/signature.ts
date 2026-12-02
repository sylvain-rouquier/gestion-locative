// Signature électronique maison (LIFE-225) : signature électronique simple (eIDAS, art. 1367 du code civil).
// Chaque signataire reçoit un lien personnel, prouve qu'il tient sa boîte mail par un code à usage unique, lit le
// document, dessine sa signature et consent. Le PDF scellé porte les signatures, une mention sur chaque page et le
// dossier de preuve (empreintes, horodatages, adresses IP) ; un second PDF de preuve donne l'empreinte du PDF scellé.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFPage, rgb } from "pdf-lib";
import type { PolicesTtf, ZoneSignature } from "./bail-pdf.js";

export const CODE_VALIDITE_MIN = 10;
export const CODE_ESSAIS_MAX = 5;
export const CODES_MAX = 6;
export const CODE_INTERVALLE_S = 60;
export const DEMANDE_VALIDITE_JOURS = 30;
export const CONSENTEMENT =
  "J'ai lu l'intégralité du document et je le signe. Je reconnais que cette signature électronique a la même valeur qu'une signature manuscrite (article 1367 du code civil).";

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Jeton de lien : 32 octets aléatoires, en base64url. */
export function nouveauJeton(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Code à 6 chiffres, sans biais (tirage rejeté au-delà du plus grand multiple de 10^6). */
export function nouveauCode(): string {
  const max = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  for (;;) {
    const [v] = crypto.getRandomValues(new Uint32Array(1));
    if (v! < max) return String(v! % 1_000_000).padStart(6, "0");
  }
}

/** Empreinte d'un code, liée au signataire et au secret du Worker : un code lu dans la base ne sert à rien. */
export const hashCode = (secret: string, signataireId: string, code: string) => sha256Hex(`${secret}:${signataireId}:${code}`);

export function masquerEmail(e: string): string {
  const [u, d] = e.split("@");
  if (!u || !d) return e;
  return `${u.slice(0, 2)}${"•".repeat(Math.max(1, u.length - 2))}@${d}`;
}

/** Date et heure de Paris, « 02/12/2026 à 14:05 (heure de Paris) ». */
export function horodatage(iso: string): string {
  const f = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}:${p.second} (heure de Paris)`;
}

export interface SignataireSigne {
  role: "locataire" | "bailleur";
  nom: string;
  email: string;
  signe_le: string;
  ip: string | null;
  user_agent: string | null;
  image: Uint8Array; // PNG
}

export interface Evenement {
  at: string;
  type: string;
  qui: string | null;
  ip: string | null;
  details: string | null;
}

const LIBELLES: Record<string, string> = {
  cree: "Demande de signature créée",
  invite: "Lien de signature envoyé par e-mail",
  relance: "Lien de signature renvoyé",
  ouvert: "Document ouvert",
  code_envoye: "Code à usage unique envoyé par e-mail",
  code_faux: "Code erroné saisi",
  signe: "Document signé (code vérifié, consentement donné)",
  scelle: "Document scellé",
  envoi_echec: "Échec d'envoi d'un e-mail (renvoyé ensuite)",
  annule: "Demande annulée",
};

const MARGE = 40;

function ecrire(page: PDFPage, font: PDFFont, s: string, x: number, y: number, size: number, couleur = rgb(0.2, 0.2, 0.2)) {
  page.drawText(s, { x, y, size, font, color: couleur });
}

function couper(font: PDFFont, s: string, size: number, largeur: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/)) {
    const t = cur ? `${cur} ${w}` : w;
    if (cur && font.widthOfTextAtSize(t, size) > largeur) {
      out.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}

/** Tampon de signature dans la zone du document (points PDF, origine en bas à gauche). */
function tampon(
  page: PDFPage,
  z: ZoneSignature,
  o: { s: SignataireSigne; demande_id: string; reg: PDFFont; bold: PDFFont; script: PDFFont; img: import("pdf-lib").PDFImage; bleu: ReturnType<typeof rgb> },
) {
  const { s, reg, bold, script, img, bleu } = o;
  const x = z.x;
  const y = z.y;
  const l = z.largeur;
  const h = z.hauteur;
  const r = 6;
  // Cadre arrondi, liseré bleu à gauche plus épais.
  const chemin = `M ${r} 0 H ${l - r} Q ${l} 0 ${l} ${r} V ${h - r} Q ${l} ${h} ${l - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  page.drawSvgPath(chemin, { x, y: y + h, borderColor: bleu, borderWidth: 0.7, borderOpacity: 0.85 });
  page.drawRectangle({ x: x + 0.35, y: y + 6, width: 2.2, height: h - 12, color: bleu });
  page.drawText("Signé électroniquement par", { x: x + 8, y: y + h - 10, size: 6, font: bold, color: bleu });
  // Signature : au centre, entre l'en-tête et le nom.
  const haut = y + h - 14;
  const bas = y + 30;
  const k = Math.min((l - 16) / img.width, (haut - bas) / img.height, 1);
  page.drawImage(img, { x: x + 8, y: bas + (haut - bas - img.height * k) / 2, width: img.width * k, height: img.height * k });
  // Trait, nom en écriture manuscrite, date et identifiant.
  page.drawLine({ start: { x: x + 8, y: y + 28 }, end: { x: x + l - 8, y: y + 28 }, thickness: 0.4, color: rgb(0.7, 0.7, 0.7) });
  let taille = 11;
  while (taille > 7 && script.widthOfTextAtSize(s.nom, taille) > l - 16) taille -= 0.5;
  page.drawText(s.nom, { x: x + 8, y: y + 15.5, size: taille, font: script, color: rgb(0.1, 0.1, 0.12) });
  page.drawText(`${horodatage(s.signe_le).replace(" (heure de Paris)", "")} · ID ${o.demande_id}`, { x: x + 8, y: y + 6, size: 5.6, font: reg, color: rgb(0.4, 0.4, 0.4) });
}

/**
 * PDF signé : signatures dans leurs zones, mention en pied de chaque page, puis le dossier de preuve en annexe.
 * L'original n'est pas modifié ailleurs : son empreinte figure dans la mention et dans le dossier.
 */
export async function scellerPdf(
  original: Uint8Array,
  o: {
    demande_id: string;
    objet: string;
    sha256_original: string;
    zones: { locataire?: ZoneSignature; bailleur?: ZoneSignature };
    signataires: SignataireSigne[];
    evenements: Evenement[];
    scelle_le: string;
  },
  ttf: PolicesTtf,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original);
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(ttf.regular, { subset: true });
  const bold = await doc.embedFont(ttf.bold, { subset: true });
  const ital = await doc.embedFont(ttf.italic, { subset: true });
  const pages = doc.getPages();

  // Tampon de chaque signataire, comme les outils du marché : cadre à liseré, « Signé électroniquement par »,
  // signature (dessinée ou écrite), nom en écriture manuscrite, date et identifiant de la demande.
  const script = ttf.script ? await doc.embedFont(ttf.script, { subset: true }) : ital;
  const BLEU = rgb(0.16, 0.25, 0.47);
  for (const s of o.signataires) {
    const z = o.zones[s.role];
    if (!z) continue;
    const page = pages[z.page] ?? pages[pages.length - 1]!;
    tampon(page, z, { s, demande_id: o.demande_id, reg, bold, script, img: await doc.embedPng(s.image), bleu: BLEU });
  }

  const mention = `Signé électroniquement (demande ${o.demande_id}) · SHA-256 de l'original : ${o.sha256_original}`;
  for (const p of pages) ecrire(p, reg, mention, MARGE - 6, 10, 5.6, rgb(0.45, 0.45, 0.45));

  // Dossier de preuve.
  let page = doc.addPage([595.28, 841.89]);
  let y = 800;
  const ligne = (s: string, f: PDFFont = reg, size = 9, retrait = 0) => {
    for (const l of couper(f, s, size, 595.28 - 2 * MARGE - retrait)) {
      if (y < 50) {
        page = doc.addPage([595.28, 841.89]);
        y = 800;
      }
      ecrire(page, f, l, MARGE + retrait, y, size, rgb(0, 0, 0));
      y -= size * 1.35;
    }
  };
  ligne("DOSSIER DE PREUVE DE SIGNATURE ÉLECTRONIQUE", bold, 13);
  y -= 6;
  ligne(`Document : ${o.objet}`);
  ligne(`Demande : ${o.demande_id}`);
  ligne(`Empreinte SHA-256 du document présenté et signé : ${o.sha256_original}`);
  ligne(`Scellé le ${horodatage(o.scelle_le)}`);
  y -= 6;
  ligne(
    "Procédé : signature électronique simple. Chaque signataire a reçu un lien personnel par e-mail, a prouvé qu'il détenait sa boîte mail en saisissant un code à usage unique reçu à cette adresse (valable 10 minutes), a pu lire le document en entier, a donné son consentement et a tracé sa signature. Le document n'a pas changé entre la première ouverture et la dernière signature : son empreinte a été vérifiée à chaque étape.",
    ital,
    8.5,
  );
  y -= 8;
  ligne("Signataires", bold, 10.5);
  for (const s of o.signataires) {
    ligne(`${s.role === "bailleur" ? "Bailleur" : "Locataire"} : ${s.nom} — ${s.email}`, bold, 9, 8);
    ligne(`Signé le ${horodatage(s.signe_le)} · adresse IP ${s.ip ?? "inconnue"}`, reg, 8.5, 8);
    if (s.user_agent) ligne(`Navigateur : ${s.user_agent.slice(0, 220)}`, reg, 7.5, 8);
    ligne(`Consentement : « ${CONSENTEMENT} »`, ital, 7.5, 8);
    y -= 4;
  }
  y -= 4;
  ligne("Journal", bold, 10.5);
  for (const e of o.evenements) {
    ligne(`${horodatage(e.at)} — ${LIBELLES[e.type] ?? e.type}${e.qui ? ` — ${e.qui}` : ""}${e.ip ? ` — IP ${e.ip}` : ""}${e.details ? ` — ${e.details}` : ""}`, reg, 8, 8);
  }
  doc.setModificationDate(new Date(o.scelle_le));
  return doc.save();
}

/** PDF de preuve séparé : l'empreinte du PDF scellé, pour en vérifier l'intégrité plus tard. */
export async function preuvePdf(o: { demande_id: string; objet: string; sha256_original: string; sha256_scelle: string; scelle_le: string; signataires: { nom: string; email: string; signe_le: string; ip: string | null }[] }, ttf: PolicesTtf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(ttf.regular, { subset: true });
  const bold = await doc.embedFont(ttf.bold, { subset: true });
  const page = doc.addPage([595.28, 841.89]);
  let y = 790;
  const l = (s: string, f = reg, size = 10) => {
    for (const x of couper(f, s, size, 595.28 - 2 * MARGE)) {
      ecrire(page, f, x, MARGE, y, size, rgb(0, 0, 0));
      y -= size * 1.4;
    }
  };
  l("CERTIFICAT DE SIGNATURE", bold, 14);
  y -= 8;
  l(`Document : ${o.objet}`);
  l(`Demande : ${o.demande_id}`);
  l(`Scellé le ${horodatage(o.scelle_le)}`);
  y -= 6;
  l(`SHA-256 du document signé (avant scellement) : ${o.sha256_original}`);
  l(`SHA-256 du PDF scellé : ${o.sha256_scelle}`);
  y -= 6;
  for (const s of o.signataires) l(`${s.nom} (${s.email}) : signé le ${horodatage(s.signe_le)}, IP ${s.ip ?? "inconnue"}`);
  y -= 6;
  l("Pour vérifier un exemplaire : calculer son empreinte SHA-256 (par exemple « shasum -a 256 fichier.pdf ») et la comparer à celle du PDF scellé ci-dessus. Une seule modification du fichier change l'empreinte.", reg, 9);
  return doc.save();
}
