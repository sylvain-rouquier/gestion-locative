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
| `src/coffre.ts` | Coffre des documents des locataires (LIFE-226), base D1 à part `gestion-locative-coffre` |
| `migrations/` | Schéma D1 |
| `migrations-coffre/` | Schéma du coffre |
| `scripts/seed.mjs` | Chargement initial depuis telos-os (registre `immo/locataires.yaml` + export Qalimo) |
| `scripts/deploy.sh` | Création des ressources, migrations, secrets, déploiement |

Montants en centimes partout dans le code et la base, en euros dans les outils MCP. Convention du compte (celle de
Qalimo) : un appel est négatif, un paiement positif ; le dépôt de garantie est suivi à part.

## Cycle du matin (phase 3)

Cron du Worker à 5h30 UTC, sans IA (`src/cycle.ts`, règles dans `src/domain/cycle.ts`) :
1. virements entrants des trois comptes lus dans Qonto, ou directement à la banque pour un compte lié (LIFE-227,
   ci-dessous), en lecture seule, et inscrits au compte du locataire reconnu dans
   le libellé ; sinon « à attribuer » (outil `virement_affecter`). Pas de doublon avec ce qui est déjà au compte.
   Le virement d'entrée (dépôt + premier loyer, en un ou plusieurs virements) est ventilé en `paiement_dg` + `paiement`
   (LIFE-245) ;
2. appels du mois courant s'il n'y en a pas (mois d'entrée, avis fait en aperçu : avis envoyé, ou appels seuls si l'avis
   est déjà parti, LIFE-245), avis du mois suivant à partir du 25, quittance dès qu'un mois est soldé, relance du loyer à J+11 (comme Qalimo),
   alerte à Sylvain à J+21, rappel d'attestation d'assurance toutes les 2 semaines.

**MODE TEST** : chaque mail part à la boîte immo de Sylvain (`[TEST → adresse du locataire]`), jamais au locataire.
Il n'y a aucun réglage pour l'envoi réel : il viendra par une PR après la décision de mise en service.

## Outils MCP

`baux_list`, `bail_get`, `compte`, `bail_creer` (nouveau locataire, LIFE-216), `bail_modifier`, `ecriture_ajouter`, `avis_echeance`, `quittance`, `document_lien`,
`cycle_lancer` (essai par défaut), `gestion_resume` (brief du matin), `virement_affecter`, `fichiers_list` et
`fichier_lien` (coffre), `bail_generer`, `bien_fiche`, `bien_fiche_modifier` (bail généré), `signature_demander`,
`signature_etat`, `signature_relancer`, `signature_annuler` (signature maison), `banque_etat` et
`banque_compte_lier` (comptes lus en direct).

Connecteur : `https://gestion-locative.<compte>.workers.dev/mcp`, connexion par la phrase de l'élément 1Password
« Gestion locative MCP login ».

Agents de telos-os (LIFE-216, `src/agent.ts`) : même MCP sans OAuth, avec `Authorization: Bearer <jeton>` (élément
1Password « gestion-locative-agent-token », secret `AGENT_TOKEN`). `/agent/mcp` sert tous les outils (CLI
`./telos locatif`), `/agent/mcp/lecture` seulement les outils en lecture (connecteur Telos).

## Coffre des documents (LIFE-226)

Tout ce qui concerne un locataire ou un bien (pièce d'identité, bail signé, états des lieux, assurance, Visale, garant,
quittances Qalimo, preuves de signature) est rangé dans une **seconde base D1**, `gestion-locative-coffre`, pour que les
documents ne remplissent pas la base de gestion (500 Mo par base en offre gratuite). R2 n'est pas activé sur le compte
(il demande une carte) : choix de Sylvain du 2026-12-02.

- Un fichier = une fiche (`fichiers`) + des morceaux de 1 Mo (`morceaux`, une ligne D1 ne dépasse pas 2 Mo), écrits dans
  un seul batch D1, donc tout ou rien. 50 Mo au plus par fichier.
- L'empreinte SHA-256 est vérifiée à chaque lecture : un fichier abîmé renvoie une erreur, jamais un contenu faux.
  Même fichier déposé deux fois pour le même bail : rangé une seule fois.
- Dépôt : `POST /agent/fichiers` (jeton agent, multipart : `fichier`, `bail` ou `bien`, `type`, `nom`, `date_document`,
  `source`, `source_ref`, `note`) ; côté telos-os, `./telos locatif deposer`.
- Lecture : `fichiers_list`, `bail_get` (champ `fichiers`) et `fichier_lien`, lien signé de 7 jours vers `/fichiers/<id>`.
- Rien n'est supprimé : pas de route ni d'outil de suppression.

## Bail généré (LIFE-224)

`bail_generer` produit le PDF du bail d'un locataire avec le texte du modèle Qalimo « Colocation - Bail individuel -
Meublé », repris mot pour mot (`src/domain/bail-texte.ts`). Le test `test/bail-texte.test.ts` compare le texte généré,
et celui extrait du PDF, à un vrai bail Qalimo (`test/qalimo/`, données personnelles remplacées) : un mot qui change
fait échouer la CI. Variantes reprises d'autres baux Qalimo : forfait de charges, sans mention du dernier loyer, hors
zone de loyer réglementé.

- Données : fiche du bien et surfaces des chambres (`bien_fiche_modifier`), naissance du bailleur, et pour le
  locataire `naissance_lieu`, `adresse_precedente`, `dernier_loyer`, `dernier_loyer_le`, `irl_trimestre`, `irl_valeur`
  (`bail_creer` ou `bail_modifier`). Ce qui manque est listé, rien n'est inventé.
- Mise en page : Liberation Serif comme Qalimo (`assets/fonts`, SIL OFL, réduite au latin), 5 pages.
- Le PDF va au coffre (type `bail`, source `gestion`), une version de plus à chaque appel, avec l'emplacement des zones
  de signature (`meta`) pour la signature maison (LIFE-225). Rien n'est envoyé.
- Pas repris : le bail collectif (écarté par Sylvain le 2026-12-01), le bail nu et les clauses optionnelles de Qalimo
  (animaux, honoraires, solidarité, sous-location, vétusté), jamais cochées dans nos baux.

## Signature électronique maison (LIFE-225)

Depuis la décision de Sylvain du 2026-12-02, liens et exemplaires signés partent au vrai signataire (demande
`mode = 'reel'`, défaut de `signature_demander`) ; `essai: true` garde tout dans la boîte immo. C'est la seule exception
au mode test : avis, quittances et relances du cycle restent à la boîte immo.

Signature électronique simple (eIDAS, art. 1367 du code civil), sans prestataire : `src/signature.ts`,
`src/signature-web.ts`, `src/domain/signature.ts`, tables dans la base du coffre (`migrations-coffre/0003`, `0006`).
Le parcours du signataire est celui des grands services de signature (LIFE-232), à nos couleurs :

1. `signature_demander` (par défaut le dernier bail généré, bailleur puis locataire) : chaque signataire reçoit à son
   tour un mail avec un bouton « Relire le document » vers son lien personnel `/signer/<jeton>` (seule l'empreinte du
   jeton est gardée ; un nouveau lien remplace l'ancien). Ce lien l'identifie : il n'y a pas de code à saisir.
2. Sur la page : accord pour signer électroniquement, puis le document affiché page par page (pdf.js) avec la balise
   « Signer » posée dans sa zone de signature et les signatures déjà posées par les autres. Un clic ouvre « Adopte ta
   signature » : son nom en écriture manuscrite (quatre styles) ou une signature dessinée. « Terminer » envoie.
3. À chaque étape, l'empreinte SHA-256 du document est revérifiée. Quand tout le monde a signé : PDF signé (un cachet
   « Signé électroniquement par », nom, date et identifiant dans chaque zone ; identifiant de l'enveloppe en pied de
   page ; aucune page ajoutée) et **certificat de signature**, document à part (enveloppe, signataires avec signature,
   horodatages et IP, journal, empreintes du document et du PDF signé). Les deux sont rangés au coffre (`bail_signe`,
   `preuve_signature`) et envoyés à chacun.
4. `signature_etat` suit une demande ; `signature_relancer` renvoie un lien ; `signature_annuler` ferme une demande
   (rien n'est effacé).

Lecteur PDF et polices manuscrites (Dancing Script, Sacramento, Caveat, Homemade Apple) : copiés de `node_modules` vers
`public/signer-assets/` par `scripts/assets.mjs` (lancé par wrangler avant `dev` et `deploy`) et servis en fichiers
statiques. Aperçu local du parcours complet, sans Cloudflare : `npx tsx scripts/apercu-signature.ts`.

**Demande en essai** : liens et exemplaires partent à la boîte immo (`[TEST → adresse]`), comme le cycle.

## Comptes bancaires lus en direct (LIFE-227)

Enable Banking (agrégateur PSD2, gratuit pour ses propres comptes, lecture seule ; `src/services/enablebanking.ts`) lit
les opérations du compte de chaque coloc sans passer par Qonto. L'accord se donne dans la banque depuis telos-os
(`./telos banque auth`, valable 180 jours) ; `banque_compte_lier` relie ensuite le compte (`account_uid`, 4 derniers
chiffres de l'IBAN, fin de l'accord) à la coloc. Tant que `cycle_depuis` est vide, le cycle reste sur Qonto ; à partir
de cette date il lit la banque et plus Qonto pour ce bien, jamais les deux (un virement compterait deux fois). Les
écritures ainsi créées ont la source `banque` (id `eb:<référence>`). `banque_etat` montre la source de chaque coloc, la
dernière lecture ou erreur, alerte 30 jours avant la fin d'un accord, et lit en essai les crédits des N derniers jours.
Secrets du Worker : `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_KEY` (1Password « Enable Banking APi », `scripts/deploy.sh`).

## Développer

```sh
npm ci
npm test && npm run typecheck
```

## Déployer

La session qui fusionne une PR déploie aussitôt depuis `main` à jour : `scripts/deploy.sh` (lit la clé Cloudflare
dans 1Password, applique les migrations D1, pose les secrets du Worker, déploie). La CI ne fait que typecheck et tests.
Chargement initial : `scripts/deploy.sh --seed ../telos-os` (IBAN des biens dans `seed/ibans.json`, jamais commité).
