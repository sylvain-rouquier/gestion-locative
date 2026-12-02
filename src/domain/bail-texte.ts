// Texte du bail, repris mot pour mot du modèle Qalimo « Colocation - Bail individuel - Meublé » (LIFE-224).
// Source : baux Qalimo signés de 2026 (Ancely ch. 4 et 5, Causses ch. 1, Amouroux ch. 2), relevés le 2026-12-02.
// Le texte est produit en blocs (titres, paragraphes, listes) : le PDF (bail-pdf.ts) les met en page, le test les
// compare au texte d'un vrai bail Qalimo (test/bail-texte.test.ts). Toute variante vient d'un bail Qalimo réel.
import { MetierError } from "./calcul.js";
import type { Bail, Bailleur, Bien } from "./types.js";

export type Bloc =
  | { t: "titre"; lignes: string[]; sous: string }
  | { t: "section"; texte: string }
  | { t: "sous"; texte: string }
  | { t: "p"; texte: string; style?: Style }
  | { t: "signatures" };

/** Mise en forme comme Qalimo : gras (parties), italique, ou libellé en italique et valeur en gras (« -libellé : valeur »). */
export type Style = "gras" | "italique" | "libelle";

/** Description du logement telle que Qalimo la met dans le bail (fiche du bien). */
export interface FicheBien {
  type_habitat: string; // « habitation »
  regime: string; // « copropriete »
  periode_construction: string; // « entre 1949 et 1974 » ou « Non renseignée »
  surface_habitable: number; // m²
  pieces_principales: number;
  autres_parties: string[];
  equipements: string[];
  chauffage: string; // « individuel »
  eau_chaude: string;
  tic: string; // « Fibre »
  dpe: string | null; // classe, « D »
  zone_reglementee: boolean;
  immeuble_privatif: string;
  immeuble_commun: string;
  logement_privatif: string; // « Chambre »
  logement_commun: string; // « Salon, Cuisine, Salle de bain, Toilettes »
  charges_detail: string[]; // « Eau froide, Electricité, … »
  conditions_specifiques: { titre: string; texte: string }[];
  ville_signature: string;
}

export interface BailleurComplet extends Bailleur {
  naissance: string | null; // AAAA-MM-JJ
  naissance_lieu: string | null;
}

/** Ce que le bail affiche du locataire et de la chambre en plus de la fiche du bail. */
export interface DonneesBail {
  naissance_lieu: string;
  adresse: string; // domicile avant l'entrée, tel qu'il doit apparaître
  surface_privative: number; // m²
  irl: { trimestre: number; annee: number; valeur: number };
  dernier_loyer: { montant: number; verse_le: string } | null; // centimes ; mention de l'art. 3-8°
}

const fr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const eur = (c: number) => `${(c / 100).toFixed(2).replace(".", ",")}€`;
const m2 = (n: number) => `${n.toFixed(2).replace(".", ",")} m2`;
const duree = (mois: number) => (mois % 12 === 0 ? `${mois / 12} an${mois > 12 ? "s" : ""}` : `${mois} mois`);

export function verifierDonnees(bail: Bail, bailleur: BailleurComplet, bien: Bien, fiche: FicheBien | null, d: Partial<DonneesBail>): asserts d is DonneesBail {
  const manque: string[] = [];
  if (!fiche) manque.push(`fiche du bien ${bien.id} (bien_fiche_modifier)`);
  if (!bailleur.naissance || !bailleur.naissance_lieu) manque.push("naissance du bailleur");
  if (!bien.iban) manque.push(`IBAN du bien ${bien.id}`);
  if (!bail.naissance) manque.push("naissance du locataire");
  if (!d.naissance_lieu) manque.push("lieu de naissance du locataire");
  if (!d.adresse) manque.push("adresse actuelle du locataire");
  if (!d.surface_privative) manque.push(`surface de la chambre ${bail.chambre}`);
  if (!d.irl) manque.push("IRL de référence (dernier trimestre publié par l'INSEE à la signature)");
  if (bail.type !== "meuble") manque.push("modèle « nu » pas encore repris (seul le meublé l'est)");
  if (manque.length) throw new MetierError("INCOMPLET", `bail ${bail.id} : il manque ${manque.join(", ")}`);
}

export function texteBail(bail: Bail, bailleur: BailleurComplet, bien: Bien, fiche: FicheBien, d: DonneesBail): Bloc[] {
  const b: Bloc[] = [];
  const p = (texte: string, style?: Style) => b.push(style ? { t: "p", texte, style } : { t: "p", texte });
  const section = (texte: string) => b.push({ t: "section", texte });
  const sous = (texte: string) => b.push({ t: "sous", texte });
  const total = bail.loyer_hc + bail.charges;

  b.push({ t: "titre", lignes: ["BAIL D'HABITATION INDIVIDUEL DE COLOCATION -", "LOGEMENT MEUBLÉ"], sous: "Local à usage d'habitation meublé soumis à la loi 89-462 du 06 juillet 1989" });

  section("DÉSIGNATION DES PARTIES");
  p("Le présent contrat est conclu entre les soussignés :");
  p("BAILLEUR :");
  p(`${bailleur.nom}, né(e) le ${fr(bailleur.naissance!)} à ${bailleur.naissance_lieu}, domicilié(e) ${bailleur.adresse}, ${bailleur.code_postal} ${bailleur.ville}`, "gras");
  p("D'une part, ci-après dénommé « LE BAILLEUR »", "italique");
  p("LOCATAIRES :");
  p(`${bail.prenom} ${bail.nom}, né(e) le ${fr(bail.naissance!)} à ${d.naissance_lieu}, domicilié(e) ${d.adresse}`, "gras");
  p("D'autre part, ci-après dénommé « LE LOCATAIRE »", "italique");

  section("DÉCLARATION DES PARTIES :");
  p("Bailleur et locataire déclarent ne pas être l'objet de poursuites ou de condamnations dans le cadre d'une procédure collective, faillite, redressement ou liquidation judiciaire, interdiction ou déchéance de droits civiques, limitant leur capacité juridique.");
  p("Nonobstant les dispositions des articles 515-4 et 1751 du code civil, les termes du présent acte et les notifications ou significations faites en application du présent acte par le bailleur seront de plein droit opposables au partenaire lié par un pacte civil de solidarité au locataire ou au conjoint du locataire si l'existence de ce partenaire ou de ce conjoint n'a pas été préalablement portée à la connaissance du bailleur");

  section("OBJET DU CONTRAT");
  p("Le présent contrat a pour objet la location d'un logement ainsi déterminé par les articles suivants.");
  sous("Désignation du bien");
  p("Le bailleur donne en location, au profit du locataire, aux clauses et conditions ci-dessous énoncées, les lieux ci-après désignés :");
  p(`-localisation du logement : ${bien.adresse} ${bien.code_postal} ${bien.ville}`, "libelle");
  p(`-type d'habitat : ${fiche.type_habitat}`, "libelle");
  p(`-régime juridique de l'immeuble : ${fiche.regime}`, "libelle");
  p(`-période de construction : ${fiche.periode_construction}`, "libelle");
  p(`-surface habitable : ${m2(fiche.surface_habitable)} dont ${m2(d.surface_privative)} de parties privatives à l’usage exclusive du locataire`);
  p(`-nombre de pièces principales : ${fiche.pieces_principales}`, "libelle");
  p(`-le cas échéant, Autres parties du logement : ${fiche.autres_parties.join(", ")}`, "libelle");
  p(`-le cas échéant, Eléments d'équipements du logement : ${fiche.equipements.join(", ")}`, "libelle");
  p("Conformément à l'article 2 du décret n° 2015-981 du 31 juillet 2015 fixant la liste des éléments de mobilier d'un logement meublé, pris pour application de l'article 25-4 de la loi du 6 juillet 1989, le logement meublé comprend les équipements suivants, tels que plus amplement décrits dans l'état des lieux établi en annexe :");
  for (const l of [
    "1° Literie comprenant couette ou couverture ;",
    "2° Dispositif d'occultation des fenêtres dans les pièces destinées à être utilisées comme chambre à coucher ;",
    "3° Plaques de cuisson ;",
    "4° Four ou four à micro-ondes ;",
    "5° Réfrigérateur et congélateur ou, au minimum, un réfrigérateur doté d'un compartiment permettant de disposer d'une température inférieure ou égale à - 6 °C ;",
    "6° Vaisselle nécessaire à la prise des repas ;",
    "7° Ustensiles de cuisine ;",
    "8° Table et sièges ;",
    "9° Etagères de rangement ;",
    "10° Luminaires ;",
    "11° Matériel d'entretien ménager adapté aux caractéristiques du logement.",
  ])
    p(l);
  p(`-modalité de production de chauffage : ${fiche.chauffage}`, "libelle");
  p(`-modalité de production d'eau chaude sanitaire : ${fiche.eau_chaude}`, "libelle");
  p(`Le cas échéant, Equipement d'accès aux technologies de l'information et de la communication : ${fiche.tic}`, "libelle");
  p("Du tout tel que ledit bien se poursuit et se comporte, avec toutes ses aisances, dépendances et immeubles par destination, servitudes et mitoyennetés, sans exception ni réserve.");
  p(`-niveau de performance du logement : classe du diagnostic de performance énergétique${fiche.dpe ? ` ${fiche.dpe}` : ""}`, "libelle");
  p("Rappel : un logement décent doit respecter les critères minimaux de performance suivants :");
  p("a) En France métropolitaine :");
  p("- A compter du 1er janvier 2025, le niveau de performance minimal du logement correspond à la classe F du DPE ;");
  p("- A compter du 1er janvier 2028, le niveau de performance minimal du logement correspond à la classe E du DPE ;");
  p("- A compter du 1er janvier 2034, le niveau de performance minimal du logement correspond à la classe D du DPE.");
  p("b) En Guadeloupe, en Martinique, en Guyane, à La Réunion et à Mayotte :");
  p("- A compter du 1er janvier 2028, le niveau de performance minimal du logement correspond à la classe F du DPE ;");
  p("- A compter du 1er janvier 2031, le niveau de performance minimal du logement correspond à la classe E du DPE.");
  p("La consommation d'énergie finale et le niveau de performance du logement sont déterminés selon la méthode du diagnostic de performance énergétique mentionné à l'article L. 126-26 du code de la construction et de l'habitation.");
  sous("Locaux et équipement à usage commun ou privatif de l'IMMEUBLE");
  p(`- Désignation des locaux et équipements accessoires de l'immeuble à usage privatif et exclusif de l'ensemble des colocataires (sauf disposition contraire ci-dessous) :${fiche.immeuble_privatif ? ` ${fiche.immeuble_privatif}` : ""}`);
  p(`- Désignation des locaux, parties, équipements et accessoires de l'immeuble à usage commun des colocataires et habitants de l'immeuble :${fiche.immeuble_commun ? ` ${fiche.immeuble_commun}` : ""}`);
  sous("Parties privatives et parties communes du LOGEMENT");
  p(`- Désignation des locaux, parties, équipements et accessoires du logement à usage privatif et exclusif du locataire :${fiche.logement_privatif ? ` ${fiche.logement_privatif}` : ""}`);
  p(`- Désignation des locaux, parties, équipements et accessoires du logement à usage commun de l'ensemble des colocataires :${fiche.logement_commun ? ` ${fiche.logement_commun}` : ""}`);
  p("Sont considérées comme parties communes du logement les pièces ci-dessus désignées ainsi que tout mobilier et équipement y figurant à l'exception de ceux appartenant aux autres colocataires, ainsi que des autres chambres du logement, et dans le respect des conditions d'utilisation telles que prévues par le règlement intérieur le cas échéant.");
  sous("Destination des lieux");
  p("Les locaux objets de la location sont loués exclusivement à usage d'HABITATION PRINCIPALE.");
  p("En conséquence, la convention liant les parties est régie principalement par les dispositions de la loi n° 89-462 du 06 juillet 1989 tendant à améliorer les rapports locatifs et portant modification de la loi n° 86-1290 du 23 décembre 1986.");
  sous("Sous-location");
  p("Le locataire ne peut, en aucun cas et sous aucun prétexte, ni céder le contrat de location, ni sous-louer le logement, en tout ou en partie, sauf avec l'accord exprès et écrit du bailleur, y compris sur le prix du loyer. Le prix du loyer au mètre carré de surface habitable des locaux sous-loués ne peut excéder celui payé par le locataire principal. Le locataire transmet préalablement au bailleur une copie du projet de convention de sous-location. Le locataire transmet au sous-locataire l'autorisation écrite du bailleur et la copie du bail en cours.");

  section("DURÉE – PRISE D'EFFET - RÉSILIATION");
  sous("Durée");
  p(`En application de l'article 25-7 de la loi 89-462 du 06 juillet 1989, le présent contrat est conclu pour une durée entière et consécutive de ${duree(bail.duree_mois)}.`);
  sous("Prise d'effet");
  p(`Les dispositions du présent bail prennent effet à compter du ${fr(bail.debut)} jusqu'au ${fr(bail.fin)}.`);
  p(`A défaut de renouvellement ou de congé donné dans les conditions de formes et de délais mentionnés ci-après, le contrat de location sera tacitement reconduit à son échéance pour une durée de ${duree(bail.duree_mois)} dans les mêmes conditions que celles initialement conclues.`);
  sous("Résiliation");
  p("Le bailleur peut résilier le contrat de location en respectant un délai de préavis de trois mois. Il ne peut donner congé qu'à l'expiration du bail. Il doit motiver sa demande. Le congé doit être justifié soit par sa décision de reprendre ou de vendre le logement, soit par un motif légitime et sérieux, notamment l'inexécution par le locataire de l'une des obligations lui incombant.");
  p("Le locataire peut résilier le contrat de location à tout moment, en respectant un délai de préavis de 1 mois.");
  p("Le congé doit être notifié par lettre recommandée avec demande d'avis de réception, signifié par acte de Commissaire de justice ou remis en main propre contre récépissé ou émargement. Ce délai court à compter du jour de la réception de la lettre recommandée, de la signification de l'acte de Commissaire de justice ou de la remise en main propre.");

  section("CONDITIONS FINANCIERES");
  sous("Loyer");
  p(`Il est précisé que le logement ${fiche.zone_reglementee ? "est" : "n'est pas"} situé dans une zone de loyer réglementé`);
  p(`Le montant du loyer initial hors charges est fixé à la somme de ${eur(bail.loyer_hc)}`);
  if (d.dernier_loyer)
    p(`Pour satisfaire aux dispositions de l’article 3-8° de la loi du 6 juillet 1989, il est précisé que le dernier loyer du précédent locataire s’élevait à la somme de ${eur(d.dernier_loyer.montant)}. Il est précisé que la date de versement du dernier loyer est le ${fr(d.dernier_loyer.verse_le)}.`);
  sous("Révision du loyer");
  p("Le loyer est révisé au terme de chaque année, à la date anniversaire de l'entrée en jouissance, ou, à défaut, au terme de chaque année du contrat. La variation est calculée sur la variation de l'indice de référence des loyers (IRL).");
  p("La variation qui en résulte ne peut excéder, à la hausse, la variation d'un indice de référence des loyers publié par l'Institut national de la statistique et des études économiques chaque trimestre et qui correspond à la moyenne, sur les douze derniers mois, de l'évolution des prix à la consommation hors tabac et hors loyers. A défaut de clause contractuelle fixant la date de référence, cette date est celle du dernier indice publié à la date de signature du contrat de location.");
  p("A défaut de manifester sa volonté d'appliquer la révision du loyer dans un délai d'un an suivant sa date de prise d'effet, le bailleur est réputé avoir renoncé au bénéfice de cette clause pour l'année écoulée.");
  p("Si le bailleur manifeste sa volonté de réviser le loyer dans le délai d'un an, cette révision de loyer prend effet à compter de sa demande.");
  p(`L'indice de base, servant de référence, est celui du ${d.irl.trimestre} trimestre de l'année ${d.irl.annee} pour une valeur de ${d.irl.valeur.toFixed(2)}.`);
  sous("Charges récupérables locataire");
  const detail = fiche.charges_detail.join(", ");
  if (bail.type_charges === "provision") {
    p("En complément du prix du loyer, le locataire payera simultanément une provision à valoir sur les charges afférentes au bien loué, et qui peuvent être constituées des taxes et impôts de toute nature incombant au locataire, et des charges dont il est redevable en contrepartie d’un service rendu lié à l’usage et à l’exploitation des différents éléments des biens loués, notamment celles visées par le décret n° 87-713 du 26 août 1987.");
    p(`Cette provision est fixée à la somme mensuelle de ${eur(bail.charges)}. Elle comprend notamment les charges locatives suivantes : ${detail}`);
    p("En application de l'article 23 de la loi du 6 juillet 1989, les charges locatives font l'objet d'une régularisation annuelle. Un mois avant cette régularisation, le bailleur en communique au locataire le décompte par nature de charges. Durant six mois à compter de l'envoi de ce décompte, les pièces justificatives sont tenues, dans des conditions normales, à la disposition des locataires. Lorsque la régularisation des charges n'a pas été effectuée avant le terme de l'année civile suivant l'année de leur exigibilité, le paiement par le locataire est effectué par douzième, s'il en fait la demande. Il est rappelé que la demande de paiement de charges locatives peut remonter sur 3 ans en arrière.");
  } else {
    p(`Les parties ont expressément décidé d’opter pour un forfait de charges. Le forfait ne peut donner lieu à complément ou à régularisation ultérieure. Le montant du forfait de charges est fixé en fonction des montants exigibles par le bailleur en application de l’article 23 de la loi du 06 juillet 1989 et peut être révisé chaque année aux mêmes conditions que le loyer principal. Ce montant ne peut pas être manifestement disproportionné au regard des charges dont le locataire ou, le cas échéant, le précédent locataire se serait acquitté. Ce forfait de charges est fixé à la somme mensuelle de ${eur(bail.charges)}. Il comprend notamment les charges locatives suivantes : ${detail}`);
  }
  sous("Modalités de paiement");
  p(`Le montant du loyer charges comprises, s'élevant à la somme de ${eur(total)}, est payable par mois et d'avance.`);
  p(`Le règlement devra être effectué le ${bail.jour_echeance} de chaque échéance, directement entre les mains du bailleur, par tout moyen en privilégiant le virement bancaire sur le RIB/IBAN suivant : ${bien.iban!.replace(/\s+/g, "")} (bénéficiaire : ${bien.beneficiaire})`);

  section("DÉPOT DE GARANTIE");
  p(`A titre de dépôt de garantie, le locataire est tenu de verser la somme de ${eur(bail.depot)} représentant au maximum DEUX mois de loyer en principal.`);
  p("Cette somme est affectée à garantir l'exécution des obligations locatives et ne pourra, sous aucun prétexte, être affectée au paiement de loyer et charges durant le cours du bail ou de l'un de ses renouvellements.");
  p("Le dépôt de garantie, non productif d'intérêts, ne fait l'objet d'aucune révision durant l'exécution du contrat de location, éventuellement renouvelé.");

  section("OBLIGATIONS DU LOCATAIRE");
  p("Il est rappelé les obligations prévues par la loi et notamment l'article 7 de la loi 89-462 du 06 juillet 1989 par lequel le locataire est obligé :");
  for (const l of [
    "- De payer le loyer et les charges récupérables aux termes convenus",
    "- D'user paisiblement des locaux loués",
    "- De répondre des dégradations et pertes qui surviennent pendant la durée du contrat",
    "- De prendre à sa charge l'entretien courant du logement, des équipements mentionnés au contrat et les menues réparations",
    "- De permettre l'accès aux lieux loués pour la préparation et l'exécution de travaux d'amélioration des parties communes ou des parties privatives",
    "- De ne pas transformer les locaux et équipements loués sans l'accord écrit du propriétaire",
    "- De s'assurer contre les risques dont il doit répondre en sa qualité de locataire et d'en justifier lors de la remise des clés et chaque année, sauf si le bailleur en a souscrit une pour son compte",
  ])
    p(l);
  sous("Droit de visite du bailleur");
  p("En cas de mise en vente du logement, ou de relocation à la suite d'un congé délivré par l'une ou l'autre des parties, le locataire s'oblige à permettre l'accès au logement et à le laisser visiter par le bailleur, ou son représentant, ainsi que par toute personne l'accompagnant pour les besoins de la vente ou de la relocation (acquéreur ou locataire potentiel, agent immobilier, diagnostiqueur…). Ces visites ont lieu les jours ouvrables uniquement, entre 8 heures et 20 heures, à l'exclusion des dimanches et jours fériés, et dans la limite de deux heures par jour.");
  p("Le bailleur informe préalablement le locataire, par tout moyen, des dates et heures de visite envisagées, en respectant un délai de prévenance raisonnable. Si le locataire ne peut accepter les dates ou heures proposées, il dispose d'un délai de 48 heures à compter de cette information pour communiquer au bailleur au moins deux autres dates et créneaux horaires, ainsi que les modalités d'accès au logement, notamment en cas d'absence.");
  p("À l'occasion d'une visite et en vue de la seule relocation ou vente du logement, le bailleur, ou toute personne mandatée par lui, est autorisé à prendre des photographies et/ou des vidéos de l'intérieur du logement. Ces images ne peuvent être utilisées que pour la diffusion des annonces de vente ou de location et ne doivent pas être conservées au-delà de cette finalité. Le bailleur prend toutes les mesures nécessaires pour qu'aucune personne ni aucun effet personnel du locataire permettant de l'identifier (photographies de famille, documents, courriers, etc.) n'apparaisse sur les images diffusées. Le locataire en est informé au préalable afin de pouvoir, s'il le souhaite, ranger ses effets personnels.");
  sous("DETENTION D'ANIMAUX");
  p("Il est rappelé au locataire qu’il est expressément et totalement interdit de détenir des animaux appartenant à la première catégorie mentionnée à l'article L. 211-12 du code rural et de la pêche maritime, c’est à-dire les chiens d’attaque.");

  section("CLAUSE RÉSOLUTOIRE");
  p("A défaut de paiement, aux termes convenus, de tout ou partie du loyer, des charges ou du dépôt de garantie, le bail sera résilié de plein droit passé le délai de SIX SEMAINES à compter d'un commandement de payer signifie par acte de Commissaire de justice et non suivi du règlement de l'intégralité des sommes dues.");
  p("En cas de défaut d'assurance par le locataire contre les risques locatifs ou de trouble de voisinage constaté par une décision de justice passée en force de chose jugée, le bail sera résilié de plein droit passé le délai d'UN MOIS à compter d'un commandement signifié par acte de commissaire de justice.");
  p("Dans ces deux éventualités, l'expulsion du locataire pourra être requise auprès du Tribunal du lieu de la situation de l'immeuble.");

  section("ÉTAT DES LIEUX");
  p("En application de l'article 3-2 de la loi 89-462 du 06 juillet 1989, un état des lieux est établi dans les mêmes formes et en autant d'exemplaires que de parties lors de la remise et de la restitution des clés. Il est établi contradictoirement et amiablement par les parties ou par un tiers mandaté par elles et joint au contrat de location.");
  p("Si l'état des lieux ne peut être établi dans les conditions prévues au premier alinéa, il est établi par un huissier de justice, sur l'initiative de la partie la plus diligente, à frais partagés par moitié entre le bailleur et le locataire et à un coût fixé par décret en Conseil d'Etat. Dans ce cas, les parties en sont avisées par l'huissier au moins sept jours à l'avance, par lettre recommandée avec demande d'avis de réception.");
  p("A défaut d'état des lieux ou de la remise d'un exemplaire de l'état des lieux à l'une des parties, la présomption établie par l'article 1731 du code civil ne peut être invoquée par celle des parties qui a fait obstacle à l'établissement de l'acte ou à sa remise à l'une des parties.");
  p("Le locataire peut demander au bailleur ou à son représentant de compléter l'état des lieux d'entrée dans un délai de dix jours à compter de son établissement. Si cette demande est refusée, le locataire peut saisir la commission départementale de conciliation territorialement compétente.");
  p("Pendant le premier mois de la période de chauffe, le locataire peut demander que l'état des lieux soit complété par l'état des éléments de chauffage.");

  if (fiche.conditions_specifiques.length) {
    section("CONDITIONS SPÉCIFIQUES");
    for (const c of fiche.conditions_specifiques) p(`${c.titre} : ${c.texte}`);
  }

  section("COMMUNICATION PAR VOIE ÉLECTRONIQUE");
  p("Les Parties conviennent que toute notification, communication ou signature dans le cadre du présent Contrat pourra être effectuée par voie électronique. Les Parties reconnaissent la validité et la force probante de tout document ou message transmis par voie électronique, sous réserve que le procédé technique utilisé permette raisonnablement de s'assurer de l'intégrité et de l'authenticité de ces communications.");
  p("Chaque Partie s'engage à veiller au bon fonctionnement de l'adresse électronique communiquée à l'autre Partie et à informer sans délai l'autre Partie de tout changement de ses coordonnées électroniques.");
  p("Les Parties conviennent que ces dispositions relatives aux communications électroniques complètent les stipulations légales en vigueur, sans y déroger. En cas de contradiction entre les modalités prévues par la loi et celles du présent Contrat, les dispositions légales d'ordre public prévaudront.");

  section("ANNEXES");
  p("- Une notice d'information relative aux droits et obligations des locataires et des bailleurs");
  p("- Un dossier de diagnostic technique comprenant :");
  for (const l of [
    "-un diagnostic de performance énergétique ;",
    "-si le logement est concerné, une copie d'un état mentionnant l'absence ou la présence de matériaux ou de produits de la construction contenant de l'amiante (pour les logements dont le permis de construire a été délivré avant le 1er juillet 1997) ;",
    "-si le logement est concerné, le constat de risque d'exposition au plomb (pour les logements dont le permis de construire a été délivré avant le 1er janvier 1949) ;",
    "-si le logement est concerné, un état de l'installation intérieure d'électricité et de gaz, dont l'objet est d'évaluer les risques pouvant porter atteinte à la sécurité des personnes (pour les logements dont l'installation a plus de 15 ans) ;",
    "-si le logement est concerné, un document comportant l'indication claire et précise de la zone de bruit définie par un plan d'exposition au bruit des aérodromes (pour les logements situé dans une zone de bruit délimitée par un plan d'exposition au bruit des aérodromes) ;",
    "-le cas échéant, un état des risques naturels et technologiques pour les zones couvertes par un plan de prévention des risques technologiques ou par un plan de prévention des risques naturels prévisibles, prescrit ou approuvé, ou dans des zones de sismicité ;",
    "-Si le logement loué est soumis au statut de la copropriété, les extraits du règlement de copropriété concernant la destination de l'immeuble, la jouissance et l'usage des parties privatives et communes, et précisant la quote-part afférente au lot loué dans chacune des catégories de charges ;",
    "- Conformément à l'article 3-3 de la loi du 6 juillet 1989 le dossier de diagnostic technique est communiqué au locataire par voie dématérialisée, sauf opposition explicite de l'une des parties au contrat.",
  ])
    p(l);
  p("Fait en deux exemplaires originaux, dont l'un a été remis au locataire qui le reconnaît.");
  p(`Fait à ${fiche.ville_signature}`);
  p("Le");
  b.push({ t: "signatures" });
  return b;
}

/** Texte brut (pour la comparaison avec un bail Qalimo et l'empreinte de la signature). */
export function texteBrut(blocs: Bloc[]): string {
  return blocs
    .map((x) => (x.t === "titre" ? [...x.lignes, x.sous].join("\n") : x.t === "signatures" ? "Signature du locataire Signature du bailleur ou du mandataire" : x.texte))
    .join("\n");
}
