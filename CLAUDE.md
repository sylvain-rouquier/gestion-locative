# gestion-locative

Gestion locative des colocations de Sylvain (LIFE-211). Lis le README pour la carte du code.

- Tâches : Linear, équipe Life, issue LIFE-211 (et ses sous-issues). Tiens-la à jour : PR, CI, déploiement, blocage.
- Branche `feat/LIFE-211-…` et PR ; la CI (typecheck, tests) doit être verte. Un push sur `main` déploie.
- **Rien n'est envoyé aux locataires** tant que Sylvain n'a pas écrit la décision de mise en service : pas de mail,
  WhatsApp ni SMS, ni code qui en envoie à une autre adresse que la boîte immo de Sylvain.
- **Qalimo en lecture seule** : aucune écriture, aucune résiliation, jusqu'à la bascule décidée par Sylvain.
- Aucun secret dans le code ni dans les commits (1Password, `scripts/deploy.sh`). Pas d'IBAN complet, pas de numéro de
  pièce d'identité dans le dépôt ; `seed/` est ignoré par git.
- Les calculs (prorata, solde, quittance) doivent rester identiques à ceux de Qalimo : chaque règle a un test
  contre un document Qalimo réel (`test/calcul.test.ts`).
- Montants en centimes (entiers) dans le code et la base.
- Rien n'est supprimé : une écriture fausse se corrige par une écriture inverse, jamais par un DELETE.
