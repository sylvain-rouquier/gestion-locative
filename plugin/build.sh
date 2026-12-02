#!/usr/bin/env bash
# Construit le zip du plugin « Gestion locative » à importer dans claude.ai (Personnaliser › Plugins › Importer).
set -euo pipefail
cd "$(dirname "$0")"
if command -v claude >/dev/null; then claude plugin validate . >/dev/null; fi
version=$(node -p "require('./.claude-plugin/plugin.json').version")
out="gestion-locative-${version}.zip"
rm -f "$out"
zip -qrX "$out" .claude-plugin .mcp.json skills README.md
echo "plugin/${out}"
