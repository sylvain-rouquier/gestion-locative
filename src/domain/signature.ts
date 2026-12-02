// Signature électronique maison (LIFE-225) : signature électronique simple (eIDAS, art. 1367 du code civil).
// Chaque signataire reçoit un lien personnel par e-mail (c'est ce lien qui l'identifie, comme chez les grands
// services de signature), lit le document, adopte sa signature (son nom en écriture manuscrite, ou dessinée) et
// consent. Le PDF signé porte un cachet « Signé électroniquement par » dans chaque zone de signature et l'identifiant
// de l'enveloppe en pied de page ; les preuves (empreintes, horodatages, adresses IP, journal) sont dans un document à
// part, le certificat de signature.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb } from "pdf-lib";
import type { PolicesTtf, ZoneSignature } from "./bail-pdf.js";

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
  /** « style » (nom en écriture manuscrite) ou « dessin ». */
  mode?: string | null;
  envoye_le?: string | null;
  ouvert_le?: string | null;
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
  signe: "Document signé (consentement donné)",
  scelle: "Document scellé, certificat émis",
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

const A4: [number, number] = [595.28, 841.89];
const ENCRE = rgb(0.16, 0.25, 0.47);
const GRIS = rgb(0.42, 0.44, 0.5);
const NOIR = rgb(0.08, 0.09, 0.12);
const TRAIT = rgb(0.84, 0.86, 0.9);
const sansFuseau = (iso: string) => horodatage(iso).replace(" (heure de Paris)", "");

/** Identifiant d'une signature (16 caractères), dérivé de l'enveloppe, du signataire, de l'heure et du document. */
export async function idSignature(demandeId: string, s: { email: string; signe_le: string }, sha256Original: string): Promise<string> {
  return (await sha256Hex(`${demandeId}:${s.email}:${s.signe_le}:${sha256Original}`)).slice(0, 16).toUpperCase();
}

function cadre(page: PDFPage, x: number, y: number, l: number, h: number, r: number, o: { bord?: ReturnType<typeof rgb>; fond?: ReturnType<typeof rgb>; epaisseur?: number }) {
  const chemin = `M ${r} 0 H ${l - r} Q ${l} 0 ${l} ${r} V ${h - r} Q ${l} ${h} ${l - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  page.drawSvgPath(chemin, { x, y: y + h, borderColor: o.bord, borderWidth: o.bord ? (o.epaisseur ?? 0.8) : 0, color: o.fond });
}

/** Image de signature ajustée dans un rectangle, calée à gauche et centrée en hauteur. */
function poser(page: PDFPage, img: PDFImage, x: number, y: number, l: number, h: number) {
  const k = Math.min(l / img.width, h / img.height);
  page.drawImage(img, { x, y: y + (h - img.height * k) / 2, width: img.width * k, height: img.height * k });
}

/** Cachet de signature dans la zone du document (points PDF, origine en bas à gauche). */
function cachet(page: PDFPage, z: ZoneSignature, o: { nom: string; signe_le: string; id: string; img: PDFImage; reg: PDFFont; bold: PDFFont }) {
  const { x, y, largeur: l, hauteur: h } = z;
  cadre(page, x, y, l, h, 7, { bord: ENCRE, fond: rgb(1, 1, 1) });
  const titre = "Signé électroniquement par :";
  page.drawText(titre, { x: x + 10, y: y + h - 10.5, size: 6.2, font: o.bold, color: ENCRE });
  poser(page, o.img, x + 12, y + 27, l - 24, h - 27 - 15);
  page.drawLine({ start: { x: x + 10, y: y + 24 }, end: { x: x + l - 10, y: y + 24 }, thickness: 0.4, color: TRAIT });
  let t = 7;
  while (t > 5 && o.reg.widthOfTextAtSize(o.nom, t) > l - 20) t -= 0.25;
  page.drawText(o.nom, { x: x + 10, y: y + 15, size: t, font: o.reg, color: NOIR });
  page.drawText(`${sansFuseau(o.signe_le)} · ID ${o.id}`, { x: x + 10, y: y + 6.5, size: 5.6, font: o.reg, color: GRIS });
}

/**
 * PDF signé : un cachet dans la zone de chaque signataire et l'identifiant de l'enveloppe en pied de chaque page.
 * Rien d'autre n'est ajouté au document : les preuves sont dans le certificat (`certificatPdf`).
 */
export async function scellerPdf(
  original: Uint8Array,
  o: {
    demande_id: string;
    sha256_original: string;
    zones: { locataire?: ZoneSignature; bailleur?: ZoneSignature };
    signataires: SignataireSigne[];
    scelle_le: string;
  },
  ttf: PolicesTtf,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original);
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(ttf.regular, { subset: true });
  const bold = await doc.embedFont(ttf.bold, { subset: true });
  const pages = doc.getPages();
  for (const s of o.signataires) {
    const z = o.zones[s.role];
    if (!z) continue;
    const page = pages[z.page] ?? pages[pages.length - 1]!;
    cachet(page, z, { nom: s.nom, signe_le: s.signe_le, id: await idSignature(o.demande_id, s, o.sha256_original), img: await doc.embedPng(s.image), reg, bold });
  }
  for (const p of pages) ecrire(p, reg, `Signé électroniquement · enveloppe ${o.demande_id}`, MARGE - 6, 10, 5.6, GRIS);
  doc.setModificationDate(new Date(o.scelle_le));
  return doc.save();
}

/**
 * Certificat de signature, document à part : enveloppe, signataires (signature, horodatages, adresse IP), journal et
 * empreintes du document présenté et du PDF signé, pour en vérifier l'intégrité plus tard.
 */
export async function certificatPdf(
  o: {
    demande_id: string;
    objet: string;
    expediteur: string;
    pages: number;
    cree_le: string;
    scelle_le: string;
    sha256_original: string;
    sha256_scelle: string;
    signataires: SignataireSigne[];
    evenements: Evenement[];
  },
  ttf: PolicesTtf,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(ttf.regular, { subset: true });
  const bold = await doc.embedFont(ttf.bold, { subset: true });
  const ital = await doc.embedFont(ttf.italic, { subset: true });
  const L = A4[0] - 2 * MARGE;
  let page!: PDFPage;
  let y = 0;
  const nouvelle = () => {
    page = doc.addPage(A4);
    page.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: ENCRE });
    y = A4[1] - 46;
  };
  const place = (h: number) => {
    if (y - h < 46) nouvelle();
  };
  const texte = (s: string, x: number, yy: number, size = 9, f: PDFFont = reg, c = NOIR) => page.drawText(s, { x, y: yy, size, font: f, color: c });
  const section = (titre: string) => {
    place(40);
    y -= 14;
    texte(titre.toUpperCase(), MARGE, y, 8, bold, ENCRE);
    y -= 5;
    page.drawLine({ start: { x: MARGE, y }, end: { x: MARGE + L, y }, thickness: 0.8, color: ENCRE });
    y -= 14;
  };
  /** Lignes « libellé : valeur » sur deux colonnes ; les valeurs longues passent à la ligne. */
  const champ = (libelle: string, valeur: string, x: number, largeur: number, yy: number): number => {
    texte(libelle, x, yy, 7, reg, GRIS);
    let h = 9.5;
    for (const l of couper(reg, valeur, 9, largeur)) {
      texte(l, x, yy - h, 9);
      h += 11;
    }
    return h + 5;
  };
  const paire = (a: [string, string], b?: [string, string]) => {
    place(34);
    const h1 = champ(a[0], a[1], MARGE, b ? L / 2 - 12 : L, y);
    const h2 = b ? champ(b[0], b[1], MARGE + L / 2, L / 2, y) : 0;
    y -= Math.max(h1, h2);
  };

  nouvelle();
  texte("Certificat de signature", MARGE, y, 20, bold, ENCRE);
  const statut = "Terminé";
  const ls = bold.widthOfTextAtSize(statut, 9) + 18;
  cadre(page, MARGE + L - ls, y - 3, ls, 17, 8.5, { fond: rgb(0.89, 0.95, 0.91) });
  texte(statut, MARGE + L - ls + 9, y + 2.5, 9, bold, rgb(0.1, 0.42, 0.24));
  y -= 15;
  texte("Signature électronique simple · règlement eIDAS, article 1367 du code civil", MARGE, y, 8.5, ital, GRIS);
  y -= 8;

  section("Enveloppe");
  paire(["Identifiant de l'enveloppe", o.demande_id], ["Statut", `Terminé le ${horodatage(o.scelle_le)}`]);
  paire(["Document", o.objet], ["Expéditeur", o.expediteur]);
  paire(["Pages du document", String(o.pages)], ["Signatures", String(o.signataires.length)]);
  paire(["Envoyée le", horodatage(o.cree_le)], ["Fuseau horaire", "Europe/Paris"]);

  section("Signataires");
  for (const s of o.signataires) {
    place(118);
    const haut = y;
    const col2 = MARGE + 200;
    const col3 = MARGE + 372;
    texte(s.nom, MARGE, y - 2, 11, bold);
    texte(s.email, MARGE, y - 15, 8.5, reg, GRIS);
    texte(s.role === "bailleur" ? "Bailleur" : "Locataire", MARGE, y - 27, 8.5, reg, GRIS);
    texte("Identification : lien personnel envoyé par e-mail", MARGE, y - 45, 7.5, reg, GRIS);
    texte(`Signature : ${s.mode === "dessin" ? "dessinée à la main" : "adoptée, style manuscrit"}`, MARGE, y - 55, 7.5, reg, GRIS);
    texte(`Adresse IP : ${s.ip ?? "inconnue"}`, MARGE, y - 65, 7.5, reg, GRIS);
    // Signature, dans le même cachet que sur le document.
    cachet(page, { page: 0, x: col2, y: haut - 70, largeur: 156, hauteur: 74 }, { nom: s.nom, signe_le: s.signe_le, id: await idSignature(o.demande_id, s, o.sha256_original), img: await doc.embedPng(s.image), reg, bold });
    let yy = haut - 2;
    for (const [lib, v] of [["Envoyé", s.envoye_le], ["Consulté", s.ouvert_le], ["Signé", s.signe_le]] as const) {
      texte(lib, col3, yy, 7, reg, GRIS);
      texte(v ? sansFuseau(v) : "—", col3, yy - 10, 9, lib === "Signé" ? bold : reg);
      yy -= 25;
    }
    y = haut - 80;
    if (s.user_agent) {
      for (const l of couper(reg, `Navigateur : ${s.user_agent.slice(0, 220)}`, 6.8, L)) {
        texte(l, MARGE, y, 6.8, reg, GRIS);
        y -= 8.5;
      }
    }
    y -= 4;
    page.drawLine({ start: { x: MARGE, y }, end: { x: MARGE + L, y }, thickness: 0.4, color: TRAIT });
    y -= 16;
  }
  y += 6;

  section("Consentement");
  for (const l of couper(ital, `Chaque signataire a accepté d'utiliser des documents et des signatures électroniques, puis a validé : « ${CONSENTEMENT} »`, 8.5, L)) {
    place(12);
    texte(l, MARGE, y, 8.5, ital);
    y -= 11.5;
  }

  section("Journal de l'enveloppe");
  for (const e of o.evenements) {
    const lignes = couper(reg, `${LIBELLES[e.type] ?? e.type}${e.qui ? ` — ${e.qui}` : ""}${e.ip ? ` — IP ${e.ip}` : ""}${e.details ? ` — ${e.details}` : ""}`, 8, L - 112);
    place(lignes.length * 10 + 4);
    texte(sansFuseau(e.at), MARGE, y, 8, reg, GRIS);
    for (const l of lignes) {
      texte(l, MARGE + 112, y, 8);
      y -= 10;
    }
    y -= 3;
  }

  section("Intégrité du document");
  paire(["Empreinte SHA-256 du document présenté aux signataires", o.sha256_original]);
  paire(["Empreinte SHA-256 du PDF signé", o.sha256_scelle]);
  for (const l of couper(reg, "Le document n'a pas changé entre la première ouverture et la dernière signature : son empreinte a été vérifiée à chaque étape. Pour vérifier un exemplaire signé, calculer son empreinte SHA-256 (par exemple « shasum -a 256 fichier.pdf ») et la comparer à celle du PDF signé ci-dessus : une seule modification du fichier change l'empreinte.", 8, L)) {
    place(12);
    texte(l, MARGE, y, 8, reg, GRIS);
    y -= 10.5;
  }
  const n = doc.getPageCount();
  doc.getPages().forEach((p, i) => {
    p.drawText(`Certificat de signature · enveloppe ${o.demande_id}`, { x: MARGE, y: 24, size: 7, font: reg, color: GRIS });
    const t = `${i + 1} / ${n}`;
    p.drawText(t, { x: MARGE + L - reg.widthOfTextAtSize(t, 7), y: 24, size: 7, font: reg, color: GRIS });
  });
  doc.setTitle(`Certificat de signature — ${o.objet}`);
  doc.setCreationDate(new Date(o.scelle_le));
  doc.setModificationDate(new Date(o.scelle_le));
  return doc.save();
}
