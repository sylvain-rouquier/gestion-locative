// Texte des mails du cycle, dans le ton de Sylvain : court, parlé, tutoiement des colocs (wiki/decisions/2026-10-31-ton-naturel-messages.md).
import { dateFr, euros, nomMois } from "./calcul.js";
import type { Bail } from "./types.js";

export interface Message {
  sujet: string;
  texte: string;
}
/** « Armaan Anil » → « Armaan » : on salue par le premier prénom. */
const pr = (b: Bail) => b.prenom.trim().split(/\s+/)[0];
const ch = (b: Bail) => `Chambre ${String(b.chambre).padStart(2, "0")}`;

export function mailAvis(b: Bail, mois: string, total: number, echeance: string): Message {
  return {
    sujet: `${ch(b)} - Ton avis d'échéance de ${nomMois(mois)}`,
    texte:
      `Salut ${pr(b)},\n\nVoici ton avis d'échéance pour ${nomMois(mois)} : ${euros(total)} à régler pour le ${dateFr(echeance)}, ` +
      `par virement sur le compte habituel (l'IBAN est dans le PDF).\n\nBonne journée,\nSylvain`,
  };
}

export function mailQuittance(b: Bail, mois: string): Message {
  return {
    sujet: `${ch(b)} - Ta quittance de ${nomMois(mois)}`,
    texte: `Salut ${pr(b)},\n\nJ'ai bien reçu ton loyer de ${nomMois(mois)}, merci ! Ta quittance est en pièce jointe.\n\nSylvain`,
  };
}

export function mailRelanceLoyer(b: Bail, mois: string, manque: number): Message {
  return {
    sujet: `${ch(b)} - Loyer de ${nomMois(mois)}`,
    texte:
      `Salut ${pr(b)},\n\nSauf erreur de ma part, je n'ai pas encore reçu ton loyer de ${nomMois(mois)} (il manque ${euros(manque)}). ` +
      `Tu peux regarder quand tu as un moment ? Si c'est déjà parti, ne tiens pas compte de ce message.\n\nMerci,\nSylvain`,
  };
}

export function mailRelanceAssurance(b: Bail): Message {
  return {
    sujet: `${ch(b)} - Attestation d'assurance`,
    texte:
      `Salut ${pr(b)},\n\nJe n'ai pas d'attestation d'assurance habitation à jour pour ta chambre. ` +
      `Tu peux me l'envoyer en réponse à ce mail ?\n\nMerci,\nSylvain`,
  };
}

/** Alerte pour Sylvain seul : plus de mail automatique au locataire après la relance. */
export function mailAlerteLoyer(b: Bail, mois: string, manque: number): Message {
  return {
    sujet: `Loyer impayé : ${b.prenom} ${b.nom} (${b.bien_id}, ${ch(b).toLowerCase()}), ${nomMois(mois)}`,
    texte:
      `${b.prenom} ${b.nom} n'a pas réglé ${nomMois(mois)} : il manque ${euros(manque)}, malgré la relance. ` +
      `Plus aucun mail automatique ne part pour ce mois : à toi de voir la suite (appel, message, Visale).`,
  };
}
