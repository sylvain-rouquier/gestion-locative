# gestion-locative

Gestion locative des trois colocations de Sylvain (Ancely, Causses, Amouroux ; 14 chambres), à la place de Qalimo
(LIFE-211). Un Worker Cloudflare : les baux et le compte de chaque locataire dans D1, les avis d'échéance et les
quittances en PDF, un serveur MCP protégé pour piloter tout ça depuis le chat.

Décision d'architecture : `wiki/decisions/2026-12-01-gestion-locative-cloudflare.md` dans telos-os.

## Ce qu'il y a

| Chemin | Rôle |
|---|---|
| `src/domain/calcul.ts` | Calculs purs : période et prorata (règle Qalimo), solde, avis d'échéance, quittance |
| `src/domain/pdf.ts` | PDF A4 des avis et quittances (pdf-lib, polices standard) |
| `src/domain/recherche.ts` | Retrouver un bail par id, id Qalimo, nom ou « causses 3 » |
| `src/store.ts` | Accès à D1 |
| `src/mcp/` | Protocole MCP (JSON-RPC), outils, liens signés vers les PDF |
| `src/index.ts` | OAuth 2.1 (phrase secrète), `/mcp`, `/docs/<id>` (PDF par lien signé, 7 jours) |
| `migrations/` | Schéma D1 |
| `scripts/seed.mjs` | Chargement initial depuis telos-os (registre `immo/locataires.yaml` + export Qalimo) |
| `scripts/deploy.sh` | Création des ressources, migrations, secrets, déploiement |

Montants en centimes partout dans le code et la base, en euros dans les outils MCP. Convention du compte (celle de
Qalimo) : un appel est négatif, un paiement positif ; le dépôt de garantie est suivi à part.

## Outils MCP

`baux_list`, `bail_get`, `compte`, `bail_modifier`, `ecriture_ajouter`, `avis_echeance`, `quittance`, `document_lien`.
Rien n'est envoyé à personne : les outils produisent les PDF et donnent un lien.

Connecteur : `https://gestion-locative.<compte>.workers.dev/mcp`, connexion par la phrase de l'élément 1Password
« Gestion locative MCP login ».

## Développer

```sh
npm ci
npm test && npm run typecheck
```

## Déployer

La session qui fusionne une PR déploie aussitôt depuis `main` à jour : `scripts/deploy.sh` (lit la clé Cloudflare
dans 1Password, applique les migrations D1, pose les secrets du Worker, déploie). La CI ne fait que typecheck et tests.
Chargement initial : `scripts/deploy.sh --seed ../telos-os` (IBAN des biens dans `seed/ibans.json`, jamais commité).
