// Modèle de la gestion locative. Montants en centimes (entiers), dates AAAA-MM-JJ, mois AAAA-MM.

export type Statut = "actif" | "preavis" | "termine" | "archive";

export interface Bailleur {
  nom: string;
  adresse: string; // « 25 Rue de l'Aqueduc »
  code_postal: string;
  ville: string;
  email: string | null;
}

export interface Bien {
  id: string; // ancely, causses, amouroux
  nom: string;
  adresse: string; // « 4 Allée des Causses »
  code_postal: string;
  ville: string;
  iban: string | null;
  beneficiaire: string; // titulaire affiché sur l'avis
}

export interface Garant {
  type: "visale" | "garantme" | "personne";
  contrat: string | null;
  visa: string | null;
  valable_jusqu_au: string | null;
  nom?: string | null;
}

export interface Assurance {
  assureur: string;
  contrat: string | null;
  fin: string | null;
}

export interface Bail {
  id: string;
  bien_id: string;
  chambre: number;
  statut: Statut;
  prenom: string;
  nom: string;
  naissance: string | null;
  email: string | null;
  telephone: string | null;
  debut: string;
  fin: string;
  duree_mois: number;
  signature: string | null;
  type: "meuble" | "nu";
  loyer_hc: number; // centimes
  charges: number; // centimes
  type_charges: "provision" | "forfait";
  depot: number; // centimes
  jour_echeance: number;
  irl_trimestre: string | null;
  irl_valeur: number | null;
  garant: Garant | null;
  assurance: Assurance | null;
  preavis: boolean;
  qalimo_tenant_id: number | null;
  notes: string[];
  // Pour le bail généré (LIFE-224)
  naissance_lieu?: string | null;
  adresse_precedente?: string | null;
  dernier_loyer?: number | null; // centimes : loyer HC du précédent locataire (art. 3-8°)
  dernier_loyer_le?: string | null;
}

/**
 * Écriture du compte d'un locataire, même convention que Qalimo : un appel (ce qui est dû) est négatif,
 * un paiement reçu est positif ; un remboursement au locataire est négatif.
 */
export const TYPES_ECRITURE = [
  "appel_loyer",
  "appel_charge",
  "appel_divers",
  "regul_charges",
  "paiement",
  "remboursement",
  "appel_dg",
  "paiement_dg",
  "remboursement_dg",
] as const;
export type TypeEcriture = (typeof TYPES_ECRITURE)[number];

/** Écritures du dépôt de garantie : suivies à part, jamais dans le solde des loyers. */
export const TYPES_DG: ReadonlySet<TypeEcriture> = new Set(["appel_dg", "paiement_dg", "remboursement_dg"]);

export interface Ecriture {
  id?: number;
  bail_id: string;
  date: string;
  type: TypeEcriture;
  montant: number; // centimes, signé
  libelle: string | null;
  /** Mois couvert par un appel de loyer ou de charges (AAAA-MM) ; null pour les paiements. */
  periode: string | null;
  source: "qalimo" | "agent" | "qonto" | "banque";
  source_id: string | null;
}
