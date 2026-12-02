// Fiche d'Ancely telle que le bail Qalimo de la ch. 5 la montre (2026-12-01).
import type { FicheBien } from "../src/domain/bail-texte.js";

export const FICHE_ANCELY: FicheBien = {
  type_habitat: "habitation",
  regime: "copropriete",
  periode_construction: "entre 1949 et 1974",
  surface_habitable: 95,
  pieces_principales: 6,
  autres_parties: ["Salon avec cuisine", "WC", "Chambre 2", "Chambre 3", "Chambre 4", "Chambre 5", "Salle de bain 2", "Salle de bain 1", "Chambre 1"],
  equipements: ["cuisine équipée", "cuisine aménagée", "TV", "Lave Vaisselle", "Lave linge séchant", "Four"],
  chauffage: "individuel",
  eau_chaude: "individuel",
  tic: "Fibre",
  dpe: "D",
  zone_reglementee: true,
  immeuble_privatif: "",
  immeuble_commun: "",
  logement_privatif: "Chambre",
  logement_commun: "Salon, Cuisine, Salle de bain, Toilettes",
  charges_detail: ["Eau froide", "Electricité", "Internet (Fibre)", "Charges de copropriété"],
  conditions_specifiques: [
    { titre: "Ménage", texte: "Le ménage de tout l'appartement doit être fait à la sortie du locataire (cuisine, salon, salles de bains et chambre du locataire), à l'exception des autres parties privatives (chambres des autres colocataires). Il est important de faire le ménage régulièrement, chaque semaine, à tour de rôle entre colocataires. En cas de non-respect du ménage, l'intervention d'une femme de ménage pourra être facturée aux différents locataires." },
    { titre: "Literie", texte: "Lors du départ du locataire, l'alèse, la couette et les oreillers doivent être nettoyés au pressing, sur présentation du ticket de caisse. À défaut, le locataire devra racheter une couette et des oreillers équivalents neufs." },
    { titre: "Joints", texte: "Le remplacement des joints de la douche et de l'évier de la salle de bains est à la charge des locataires s'ils ont été détériorés ou s'ils sont dans un état moins bon que celui constaté lors de l'état des lieux d'entrée." },
  ],
  ville_signature: "Toulouse",
};
