# gestion-locative

Gestion locative des colocations de Sylvain (LIFE-211). Lis le README pour la carte du code.

- Tâches : Linear, équipe Life, issue LIFE-211 (et ses sous-issues). Tiens-la à jour : PR, CI, déploiement, blocage.
- Branche `feat/LIFE-211-…` et PR ; la CI (typecheck, tests) doit être verte.
- **Déploiement : la session qui fusionne déploie elle-même**, juste après la fusion, avec `scripts/deploy.sh` depuis
  `main` à jour (clé Cloudflare lue dans 1Password). La CI ne déploie pas : une session cloud ne peut pas poser les
  secrets GitHub Actions (décision de Sylvain, 2026-12-01). Note le déploiement dans LIFE-211.
- **Rien n'est envoyé aux locataires** tant que Sylvain n'a pas écrit la décision de mise en service : pas de mail,
  WhatsApp ni SMS, ni code qui en envoie à une autre adresse que la boîte immo de Sylvain.
  Seule exception, décision écrite de Sylvain du 2026-12-02 : la **signature électronique** (lien, code, exemplaire
  signé) part au vrai signataire (`envoyerSignature`, demandes `mode = 'reel'`). Avis, quittances et relances restent en test.
- **Qalimo en lecture seule** : aucune écriture, aucune résiliation, jusqu'à la bascule décidée par Sylvain.
- Aucun secret dans le code ni dans les commits (1Password, `scripts/deploy.sh`). Pas d'IBAN complet, pas de numéro de
  pièce d'identité dans le dépôt ; `seed/` est ignoré par git.
- Les calculs (prorata, solde, quittance) doivent rester identiques à ceux de Qalimo : chaque règle a un test
  contre un document Qalimo réel (`test/calcul.test.ts`).
- Montants en centimes (entiers) dans le code et la base.
- Rien n'est supprimé : une écriture fausse se corrige par une écriture inverse, jamais par un DELETE.
