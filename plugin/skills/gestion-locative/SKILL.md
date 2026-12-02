---
name: gestion-locative
description: Règles et outils de la gestion locative des colocations de Sylvain Rouquier (15 allée d'Ancely, 4 allée des Causses, 20 chemin Amouroux à Toulouse), qui remplace Qalimo — baux, comptes des locataires, avis d'échéance, quittances, cycle du matin. À charger dès qu'on parle d'un locataire, d'un bail, d'un loyer, d'une quittance, d'un avis d'échéance ou d'un dépôt de garantie.
---

# Gestion locative

Trois colocations meublées à Toulouse, baux individuels par chambre : **Ancely** (5 ch.), **Causses** (5 ch.),
**Amouroux** (4 ch.). Le connecteur `gestion-locative` tient les baux et le compte de chaque locataire ; il remplace
Qalimo, qui tourne encore en parallèle jusqu'à la bascule de janvier 2027.

## Conventions
- Montants en euros TTC, dates AAAA-MM-JJ, mois AAAA-MM.
- Un bail se désigne par son id (`causses-ch1-2026-10-chevalier`), son id Qalimo ou des mots (« chevalier », « causses 1 » :
  le bail en cours l'emporte).
- Compte d'un locataire : un **appel est négatif**, un **paiement positif**. Solde négatif = le locataire doit. Le dépôt de
  garantie est suivi à part (`depot_detenu`).
- Pas de quittance pour un mois qui n'est pas entièrement payé.

## Outils
| Besoin | Outil | Écrit ? |
|---|---|---|
| Point du jour : retards, virements à attribuer, derniers mails du cycle | `gestion_resume` | non |
| Baux (en cours par défaut ; `bien`, `tous`) | `baux_list` | non |
| Un bail, son solde, son dépôt, ses avis et quittances | `bail_get` | non |
| Toutes les écritures d'un locataire | `compte` | non |
| Lien (7 jours) vers le PDF d'un avis ou d'une quittance | `document_lien` | non |
| Nouveau locataire | `bail_creer` | oui |
| Changer un bail (statut, fin, préavis, loyer, e-mail, garant, assurance, note) | `bail_modifier` | oui |
| Rattacher un virement reçu à un locataire | `virement_affecter` | oui |
| Paiement hors Qonto, remboursement, régule, appel divers | `ecriture_ajouter` | oui |
| Avis d'échéance / quittance en PDF | `avis_echeance`, `quittance` | oui (document produit, rien n'est envoyé) |
| Cycle du matin (essai par défaut) | `cycle_lancer` | `essai: false` seulement |

## Règles
- **Lire librement, écrire sur demande.** Un outil qui écrit ne s'appelle que si Sylvain le demande dans la conversation,
  pour cette action-là ; annonce-la en une phrase (« j'inscris le paiement de 550 € d'Eddy au 2026-12-05 ») puis donne
  le résultat. `cycle_lancer` sans `essai: false`, toujours.
- **Rien n'est supprimé** : une écriture fausse se corrige par une écriture inverse.
- **MODE TEST jusqu'à la mise en service** : le cycle du matin (6h30) envoie avis, quittances et relances à la boîte immo
  de Sylvain, avec le sujet `[TEST → adresse du locataire]`, jamais aux locataires. Rien ne part aux locataires avant la
  décision écrite de Sylvain.
- **Locataires et candidats** : Sylvain gère lui-même les échanges. Pas de message à un locataire ; un brouillon seulement
  s'il le demande, court, parlé, en tutoyant.
- Jamais d'IBAN complet ni de numéro de pièce d'identité dans une réponse.
- Une erreur d'outil se lit telle quelle (`OCCUPEE`, `EXISTE`, `DEJA_TRAITE`, `BAD_ARG`…) : explique-la, ne contourne pas.
