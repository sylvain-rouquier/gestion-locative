---
name: point-loyers
description: Point des loyers des colocations de Sylvain (Ancely, Causses, Amouroux) avec le connecteur gestion-locative — qui a payé, qui est en retard et de combien, solde d'un locataire, virements reçus pas encore attribués. À utiliser quand Sylvain demande qui a payé, où en sont les loyers, si un locataire est en retard, le solde ou le dépôt d'un locataire.
---

# Point des loyers

Charge d'abord la skill `gestion-locative`. Lecture seule, sauf si Sylvain demande d'attribuer un virement.

## Étapes
1. `gestion_resume` : `retards` (pour chaque bail, le mois le plus ancien impayé, ce qui manque, l'échéance passée) et
   `virements_a_affecter` (virements reçus que le cycle n'a pas su rattacher : date, montant, libellé, coloc).
2. `baux_list` pour le total attendu du mois : loyer HC + charges de chaque bail en cours (un bail commencé ou fini dans
   le mois est au prorata : `compte` donne l'appel exact).
3. Pour un locataire dont on parle : `compte` (écritures et solde) ou `bail_get` (solde, dépôt, quittances).
4. Un virement à attribuer : propose le locataire probable (nom dans le libellé, montant égal au loyer ou au manque d'un
   mois ; un parent, Visale ou la CAF peut payer pour lui). Sur l'accord de Sylvain : `virement_affecter`
   (`virement_id`, `bail`), puis le nouveau solde. Dans le doute, « à vérifier ».

## Réponse
Par coloc : ✅ payé · 🟠 partiel (ce qui manque) · 🔴 rien reçu après l'échéance · ⏳ pas encore dû · ❔ à vérifier, avec
le total reçu sur le total attendu. À l'oral : « Tout est rentré sauf Lucas à Causses, il manque 450 euros. »

Un retard : le cycle a déjà préparé la relance à J+11 (en mode test, dans la boîte immo) ; rien d'autre à envoyer. Plus
de 30 jours, un garant à actionner ou une mise en demeure : signale-le à Sylvain, ne rédige rien.
