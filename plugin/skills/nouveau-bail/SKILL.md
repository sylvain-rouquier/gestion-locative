---
name: nouveau-bail
description: Arrivée ou départ d'un locataire dans les colocations de Sylvain avec le connecteur gestion-locative — créer le bail d'un nouveau locataire (bail_creer), mettre le sortant en préavis avec sa date de départ, compléter un bail (signature, assurance, garant Visale, e-mail). À utiliser quand Sylvain dit qu'un locataire arrive, qu'un bail est signé, qu'un locataire a donné son congé ou qu'il faut corriger un bail.
---

# Arrivée et départ d'un locataire

Charge d'abord la skill `gestion-locative`. Chaque écriture se fait parce que Sylvain l'a demandée ; récapitule les
valeurs en une ligne avant d'appeler l'outil.

## Départ (congé reçu)
`bail_modifier` sur le bail du sortant : `champs` = `{ "statut": "preavis", "preavis": true, "fin": "<date de départ>" }`
et `note` = « Congé reçu le AAAA-MM-JJ ». Le préavis se compte depuis la réception du congé, jamais raccourci ; une sortie
anticipée seulement à l'entrée d'un remplaçant. Le cycle fera le dernier avis au prorata.

## Arrivée
1. Conditions : reprendre celles du bail précédent de la chambre (`baux_list` avec `bien` et `tous`, puis `bail_get`) —
   loyer HC, charges (provision du bien), **dépôt = 2 mois de loyer HC** (plafond du meublé), échéance le 5, meublé,
   12 mois. Ce que Sylvain dit l'emporte.
2. La chambre doit être libre à la date d'entrée : sinon `bail_creer` répond `OCCUPEE` → d'abord le départ ci-dessus.
3. `bail_creer` : `bien`, `chambre`, `prenom`, `nom`, `debut`, `loyer_hc`, `charges`, `depot`, et si connus `email`,
   `telephone`, `naissance`, `signature`, `garant`, `assurance`, `qalimo_tenant_id` (tant que Qalimo tourne en parallèle).
   L'appel du dépôt est inscrit à la date d'entrée ; l'avis du premier mois (prorata) part avec le cycle à partir du 25.
4. Dis l'id du bail créé et ce qui manque encore (signature, assurance, Visale).

## Compléter un bail
`bail_modifier` avec `champs` :
- signature : `{ "signature": "AAAA-MM-JJ" }` ;
- assurance : `{ "assurance": { "assureur": "…", "contrat": "…", "fin": "AAAA-MM-JJ" } }` (le cycle relance l'attestation
  toutes les 2 semaines tant qu'elle manque) ;
- Visale : `{ "garant": { "type": "visale", "contrat": "B…", "visa": "V…", "valable_jusqu_au": "AAAA-MM-JJ" } }`. Le contrat
  Visale se signe par Sylvain lui-même, jamais à sa place ;
- e-mail, téléphone, loyer, charges, IRL (`irl_trimestre` « T3 2026 », `irl_valeur`).
