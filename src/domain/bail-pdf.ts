// PDF du bail (LIFE-224), mis en page comme les baux Qalimo : Liberation Serif (la police des baux Qalimo, SIL OFL,
// assets/fonts, réduite au latin), titres de section en bleu, texte justifié, pagination « n / N ».
// Les polices sont incorporées : le rendu est le même dans tous les lecteurs PDF.
// Renvoie aussi l'emplacement des deux zones de signature (dernière page) pour la signature maison (LIFE-225).
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFPage, rgb } from "pdf-lib";
import type { Bloc, Style } from "./bail-texte.js";

const A4: [number, number] = [595.28, 841.89];
const MX = 34;
const MT = 40;
const MB = 46;
const LARG = A4[0] - 2 * MX;
const BLEU = rgb(0.16, 0.25, 0.47);
const NOIR = rgb(0, 0, 0);
const TAILLE = 8.4;

export interface ZoneSignature {
  page: number; // index 0
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
}

export interface BailPdf {
  pdf: Uint8Array;
  pages: number;
  signatures: { locataire: ZoneSignature; bailleur: ZoneSignature };
}

interface Polices {
  reg: PDFFont;
  bold: PDFFont;
  ital: PDFFont;
}

interface Segment {
  texte: string;
  font: PDFFont;
}

/** Coupe des segments de styles différents en lignes de mots ; chaque mot garde sa police. */
function lignes(segs: Segment[], size: number, largeur: number): { mot: string; font: PDFFont }[][] {
  const mots = segs.flatMap((s) => s.texte.split(/\s+/).filter(Boolean).map((mot) => ({ mot, font: s.font })));
  const out: { mot: string; font: PDFFont }[][] = [];
  let cur: { mot: string; font: PDFFont }[] = [];
  let w = 0;
  for (const m of mots) {
    const mw = m.font.widthOfTextAtSize(m.mot, size);
    const sp = cur.length ? m.font.widthOfTextAtSize(" ", size) : 0;
    if (cur.length && w + sp + mw > largeur) {
      out.push(cur);
      cur = [m];
      w = mw;
    } else {
      cur.push(m);
      w += sp + mw;
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

function segments(texte: string, style: Style | undefined, f: Polices): Segment[] {
  if (style === "gras") return [{ texte, font: f.bold }];
  if (style === "italique") return [{ texte, font: f.ital }];
  if (style === "libelle") {
    const i = texte.indexOf(" : ");
    if (i > 0) return [{ texte: texte.slice(0, i + 2), font: f.ital }, { texte: texte.slice(i + 3), font: f.bold }];
  }
  return [{ texte, font: f.reg }];
}

/** Fichiers TTF de Liberation Serif (assets/fonts) : importés par le Worker, lus sur le disque par les tests. */
export interface PolicesTtf {
  regular: Uint8Array | ArrayBuffer;
  bold: Uint8Array | ArrayBuffer;
  italic: Uint8Array | ArrayBuffer;
  /** Écriture manuscrite (Dancing Script, SIL OFL) : nom des signataires sur le tampon de signature (LIFE-225). */
  script?: Uint8Array | ArrayBuffer;
}

export async function bailPdf(blocs: Bloc[], meta: { titre: string; auteur: string }, ttf: PolicesTtf): Promise<BailPdf> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(meta.titre);
  doc.setAuthor(meta.auteur);
  doc.setCreator("gestion-locative");
  doc.setProducer("gestion-locative");
  const f: Polices = {
    reg: await doc.embedFont(ttf.regular, { subset: true }),
    bold: await doc.embedFont(ttf.bold, { subset: true }),
    ital: await doc.embedFont(ttf.italic, { subset: true }),
  };
  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - MT;
  const place = (h: number) => {
    if (y - h < MB) {
      page = doc.addPage(A4);
      y = A4[1] - MT;
    }
  };

  const paragraphe = (segs: Segment[], o: { size?: number; couleur?: ReturnType<typeof rgb>; centre?: boolean; x?: number; apres?: number } = {}) => {
    const size = o.size ?? TAILLE;
    const x0 = o.x ?? MX;
    const larg = LARG - (x0 - MX);
    const ls = lignes(segs, size, larg);
    const lh = size * 1.22;
    ls.forEach((l, k) => {
      place(lh);
      y -= lh;
      const largeurs = l.map((m) => m.font.widthOfTextAtSize(m.mot, size));
      const total = largeurs.reduce((a, b) => a + b, 0);
      const espace = l[0]!.font.widthOfTextAtSize(" ", size);
      const derniere = k === ls.length - 1;
      const gap = !derniere && !o.centre && l.length > 1 ? (larg - total) / (l.length - 1) : espace;
      let x = o.centre ? A4[0] / 2 - (total + espace * (l.length - 1)) / 2 : x0;
      l.forEach((m, i) => {
        page.drawText(m.mot, { x, y, size, font: m.font, color: o.couleur ?? NOIR });
        x += largeurs[i]! + gap;
      });
    });
    y -= o.apres ?? size * 0.55;
  };

  for (const b of blocs) {
    switch (b.t) {
      case "titre":
        y -= 6;
        for (const l of b.lignes) paragraphe([{ texte: l, font: f.bold }], { size: 15.5, centre: true, apres: 0 });
        y -= 10;
        paragraphe([{ texte: b.sous, font: f.ital }], { size: 7.6, centre: true, apres: 14 });
        break;
      case "section":
        place(48);
        y -= 16;
        paragraphe([{ texte: b.texte, font: f.bold }], { size: 10.4, couleur: BLEU, x: MX + 18, apres: 6 });
        break;
      case "sous":
        place(34);
        y -= 4;
        paragraphe([{ texte: b.texte, font: f.bold }], { size: 9.4, x: MX + 18, apres: 5 });
        break;
      case "p":
        paragraphe(segments(b.texte, b.style, f));
        break;
      case "signatures":
        break;
    }
  }

  // Zones de signature, comme Qalimo : deux colonnes sous « Le ».
  const hauteur = 90;
  place(hauteur + 20);
  y -= 22;
  const col = (x: number, libelle: string) => page.drawText(libelle, { x, y, size: TAILLE, font: f.ital, color: NOIR });
  col(MX + 32, "Signature du locataire");
  col(MX + 222, "Signature du bailleur ou du mandataire");
  const idx = doc.getPageCount() - 1;
  const signatures = {
    locataire: { page: idx, x: MX + 20, y: y - hauteur - 6, largeur: 170, hauteur },
    bailleur: { page: idx, x: MX + 215, y: y - hauteur - 6, largeur: 170, hauteur },
  };

  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    const s = `${i + 1} / ${pages.length}`;
    pg.drawText(s, { x: A4[0] - MX - f.reg.widthOfTextAtSize(s, 9), y: 22, size: 9, font: f.reg, color: NOIR });
  });
  return { pdf: await doc.save(), pages: pages.length, signatures };
}
