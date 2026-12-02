# Plugin Claude « Gestion locative »

Le MCP de la gestion locative (ce dépôt) et ses skills, seul, pour le tester ou s'en servir depuis n'importe quel Claude
(app, voix, Cowork, Claude Code). LIFE-216.

- **Connecteur** (`.mcp.json`) : `https://gestion-locative.sylvainrouquier.workers.dev/mcp`. Connexion OAuth : la page
  demande la phrase de l'élément 1Password « Gestion locative MCP login » (coffre Telos-OS Ajouts).
- **Skills** : `gestion-locative` (règles et carte des outils), `point-loyers` (qui a payé, retards, virements à
  attribuer), `nouveau-bail` (arrivée et départ d'un locataire).

Construire le zip : `plugin/build.sh` → `plugin/gestion-locative-<version>.zip`, à importer dans claude.ai ›
Personnaliser › Plugins › Ajouter › Importer un plugin. Monter `version` dans `.claude-plugin/plugin.json` à chaque
modification.
