// PDF des avis d'échéance et des quittances (A4, polices standard, aucune ressource externe : tourne dans le Worker).
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { type Avis, dateFr, euros, nomMois, type Quittance } from "./calcul.js";
import type { Bail, Bailleur, Bien } from "./types.js";

const A4: [number, number] = [595.28, 841.89];
const M = 56; // marge
const INK = rgb(0.11, 0.11, 0.1);
const MUTED = rgb(0.42, 0.41, 0.38);
const LINE = rgb(0.85, 0.84, 0.81);
const ACCENT = rgb(0.12, 0.37, 0.29);

interface Ctx {
  page: PDFPage;
  reg: PDFFont;
  bold: PDFFont;
  y: number;
}

function text(c: Ctx, s: string, x: number, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: boolean; center?: boolean } = {}) {
  const size = o.size ?? 10;
  const font = o.bold ? c.bold : c.reg;
  const w = font.widthOfTextAtSize(s, size);
  const px = o.right ? x - w : o.center ? x - w / 2 : x;
  c.page.drawText(s, { x: px, y: c.y, size, font, color: o.color ?? INK });
}

/** Coupe un texte en lignes qui tiennent dans `width`. */
function wrap(font: PDFFont, s: string, size: number, width: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(" ")) {
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > width && cur) {
      out.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}

const rule = (c: Ctx, y = c.y) => c.page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.6, color: LINE });

function entete(c: Ctx, titre: string, sousTitre: string, editeLe: string) {
  c.y = A4[1] - M;
  text(c, `Édité le ${dateFr(editeLe)}`, A4[0] - M, { size: 9, color: MUTED, right: true });
  c.y -= 44;
  text(c, titre, A4[0] / 2, { size: 20, bold: true, center: true, color: ACCENT });
  c.y -= 18;
  text(c, sousTitre, A4[0] / 2, { size: 10.5, center: true, color: MUTED });
  c.y -= 36;
}

function parties(c: Ctx, bailleur: Bailleur, bail: Bail, bien: Bien) {
  const col2 = A4[0] / 2 + 10;
  text(c, "BAILLEUR", M, { size: 8.5, bold: true, color: MUTED });
  text(c, "LOCATAIRE", col2, { size: 8.5, bold: true, color: MUTED });
  c.y -= 16;
  const gauche = [bailleur.nom, bailleur.adresse, `${bailleur.code_postal} ${bailleur.ville}`];
  const droite = [`${bail.prenom} ${bail.nom}`, `${bien.adresse}, chambre ${bail.chambre}`, `${bien.code_postal} ${bien.ville}`];
  for (let i = 0; i < 3; i++) {
    text(c, gauche[i]!, M, { bold: i === 0 });
    text(c, droite[i]!, col2, { bold: i === 0 });
    c.y -= 14;
  }
  c.y -= 12;
  text(c, "LOGEMENT", M, { size: 8.5, bold: true, color: MUTED });
  c.y -= 16;
  text(c, `Chambre ${bail.chambre} · ${bien.adresse} · ${bien.code_postal} ${bien.ville} (location ${bail.type === "meuble" ? "meublée" : "nue"})`, M);
  c.y -= 28;
}

function ligne(c: Ctx, gauche: string, droite: string, o: { bold?: boolean; muted?: boolean } = {}) {
  text(c, gauche, M + 8, { bold: o.bold, color: o.muted ? MUTED : INK });
  text(c, droite, A4[0] - M - 8, { bold: o.bold, right: true, color: o.muted ? MUTED : INK });
  c.y -= 8;
  rule(c);
  c.y -= 16;
}

function pied(c: Ctx, s: string) {
  const save = c.y;
  c.y = M - 10;
  rule(c, M + 4);
  text(c, s, M, { size: 8, color: MUTED });
  text(c, "Page 1 sur 1", A4[0] - M, { size: 8, color: MUTED, right: true });
  c.y = save;
}

async function nouveau(titre: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(titre);
  doc.setAuthor("Sylvain ROUQUIER");
  doc.setProducer("gestion-locative");
  doc.setCreator("gestion-locative");
  const page = doc.addPage(A4);
  const c: Ctx = { page, reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), y: 0 };
  return { doc, c };
}

const libellePeriode = (p: { debut: string; fin: string }) => `Période du ${dateFr(p.debut)} au ${dateFr(p.fin)}`;

export async function pdfAvis(a: Avis, bail: Bail, bien: Bien, bailleur: Bailleur): Promise<Uint8Array> {
  const { doc, c } = await nouveau(`Avis d'échéance ${nomMois(a.periode.mois)} — ${bail.prenom} ${bail.nom}`);
  entete(c, "Avis d’échéance", libellePeriode(a.periode), a.edite_le);
  parties(c, bailleur, bail, bien);

  const situation =
    a.solde_anterieur === 0 ? "solde à jour" : a.solde_anterieur < 0 ? `montant restant dû ${euros(-a.solde_anterieur)}` : `avoir en votre faveur ${euros(a.solde_anterieur)}`;
  text(c, `Situation de votre compte au ${dateFr(a.date_echeance)} : ${situation}`, M, { size: 10 });
  c.y -= 24;
  text(c, "Désignation", M + 8, { size: 8.5, bold: true, color: MUTED });
  text(c, "Montant", A4[0] - M - 8, { size: 8.5, bold: true, color: MUTED, right: true });
  c.y -= 8;
  rule(c);
  c.y -= 16;
  const prorata = a.periode.complet ? "" : ` (prorata ${a.periode.jours}/${a.periode.jours_mois} jours)`;
  ligne(c, `Loyer de ${nomMois(a.periode.mois)}${prorata}`, euros(a.montants.loyer));
  if (a.montants.charges) ligne(c, `${bail.type_charges === "forfait" ? "Forfait de charges" : "Provision sur charges"} de ${nomMois(a.periode.mois)}${prorata}`, euros(a.montants.charges));
  if (a.solde_anterieur !== 0) {
    ligne(c, "Sous-total de la période", euros(a.montants.total), { muted: true });
    ligne(c, a.solde_anterieur < 0 ? "Report du solde antérieur (reste dû)" : "Avoir antérieur déduit", `${a.solde_anterieur < 0 ? "+ " : "- "}${euros(Math.abs(a.solde_anterieur))}`);
  }
  c.y -= 6;
  c.page.drawRectangle({ x: M, y: c.y - 14, width: A4[0] - 2 * M, height: 34, color: rgb(0.94, 0.96, 0.95) });
  c.y += 2;
  text(c, "Total à payer", M + 12, { bold: true, size: 11.5 });
  text(c, euros(a.total_a_payer), A4[0] - M - 12, { bold: true, size: 13, right: true, color: ACCENT });
  c.y -= 44;
  text(c, `Date du paiement à effectuer : ${dateFr(a.date_echeance)}`, M, {});
  c.y -= 15;
  if (bien.iban) text(c, `Par virement à : ${bien.beneficiaire} — IBAN ${bien.iban.replace(/(.{4})/g, "$1 ").trim()}`, M, {});
  c.y -= 15;
  text(c, `Merci d’indiquer « Loyer ${nomMois(a.periode.mois)} ${bail.nom} » en libellé du virement.`, M, { color: MUTED, size: 9 });
  c.y -= 40;
  text(c, "Cet avis ne vaut pas quittance de loyer.", A4[0] / 2, { center: true, color: MUTED, size: 9 });
  pied(c, `Avis d’échéance du ${dateFr(a.periode.debut)} au ${dateFr(a.periode.fin)}`);
  return doc.save();
}

export async function pdfQuittance(q: Quittance, bail: Bail, bien: Bien, bailleur: Bailleur): Promise<Uint8Array> {
  const { doc, c } = await nouveau(`Quittance de loyer ${nomMois(q.periode.mois)} — ${bail.prenom} ${bail.nom}`);
  entete(c, "QUITTANCE DE LOYER", libellePeriode(q.periode), q.edite_le);
  parties(c, bailleur, bail, bien);

  const corps =
    `Je soussigné ${bailleur.nom}, bailleur du logement désigné ci-dessus, déclare avoir reçu de ${bail.prenom} ${bail.nom} ` +
    `la somme de ${euros(q.montants.total)} au titre du loyer et des charges de la période du ${dateFr(q.periode.debut)} au ` +
    `${dateFr(q.periode.fin)}, et lui en donne quittance, sous réserve de tous mes droits.`;
  for (const l of wrap(c.reg, corps, 10, A4[0] - 2 * M)) {
    text(c, l, M);
    c.y -= 14;
  }
  c.y -= 14;
  text(c, "DÉTAIL DU PAIEMENT", M, { size: 8.5, bold: true, color: MUTED });
  c.y -= 8;
  rule(c);
  c.y -= 16;
  ligne(c, "Période", `${dateFr(q.periode.debut)} au ${dateFr(q.periode.fin)}`);
  ligne(c, "Loyer (hors charges)", euros(q.montants.loyer));
  if (q.montants.charges) ligne(c, bail.type_charges === "forfait" ? "Forfait de charges" : "Provision sur charges", euros(q.montants.charges));
  ligne(c, "Date du paiement", dateFr(q.paye_le));
  c.y -= 6;
  c.page.drawRectangle({ x: M, y: c.y - 14, width: A4[0] - 2 * M, height: 34, color: rgb(0.94, 0.96, 0.95) });
  c.y += 2;
  text(c, "Montant acquitté pour la période", M + 12, { bold: true, size: 11.5 });
  text(c, euros(q.montants.total), A4[0] - M - 12, { bold: true, size: 13, right: true, color: ACCENT });
  c.y -= 44;
  text(c, `Solde du compte au ${dateFr(q.edite_le)} : ${q.solde_au >= 0 ? euros(q.solde_au) : `${euros(-q.solde_au)} restant dû`}`, M, {});
  c.y -= 30;
  const mention =
    "Cette quittance annule tous les reçus qui auraient pu être établis précédemment en cas de paiement partiel du montant " +
    "du présent terme. Elle est à conserver pendant trois ans par le locataire (loi n° 89-462 du 6 juillet 1989, art. 21 et 7-1).";
  for (const l of wrap(c.reg, mention, 8.5, A4[0] - 2 * M)) {
    text(c, l, M, { size: 8.5, color: MUTED });
    c.y -= 12;
  }
  c.y -= 18;
  text(c, `Fait à ${bailleur.ville}, le ${dateFr(q.edite_le)}`, M);
  c.y -= 16;
  text(c, bailleur.nom, M, { bold: true });
  pied(c, `Quittance de loyer de ${nomMois(q.periode.mois)}`);
  return doc.save();
}

/** Nom de fichier rangé dans le Drive : Quittance_MM-AAAA_<Prénom>_<NOM>.pdf (décision quittances-dossier-locataire). */
export function nomFichier(type: "quittance" | "avis", mois: string, bail: Pick<Bail, "prenom" | "nom">): string {
  const p = (s: string) => s.trim().replace(/\s+/g, "-");
  return `${type === "quittance" ? "Quittance" : "Avis-echeance"}_${mois.slice(5, 7)}-${mois.slice(0, 4)}_${p(bail.prenom)}_${p(bail.nom)}.pdf`;
}
