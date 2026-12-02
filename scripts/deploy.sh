#!/bin/bash
# Déploie la gestion locative (Cloudflare Worker + D1 + KV). Idempotent, aucun secret affiché.
#   scripts/deploy.sh            ressources, migrations, secrets, Worker
#   scripts/deploy.sh --seed <telos-os>   en plus : chargement initial des baux et des comptes (INSERT OR IGNORE)
# Éléments 1Password : « Cloudflare » (credential, account_id), « google-oauth-app » (username, credential),
#   « google-immo » (refresh_token : envoi des mails de test depuis la boîte immo), « qonto-lmnp-ancely|causses|amouroux »
#   (username, credential : lecture des virements), « Enable Banking APi » (application_id et fichier <id>.pem : lecture
#   directe des comptes, LIFE-227). Créés s'ils manquent dans « Telos-OS Ajouts » :
#   « Gestion locative MCP login » (phrase de connexion au MCP), « gestion-locative-doc-link-secret » (clé des liens PDF),
#   « gestion-locative-agent-token » (jeton des agents telos-os : /agent/mcp, CLI et connecteur Telos).
# Sans 1Password mais avec CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID dans l'environnement : migrations et Worker seulement.
set -euo pipefail
trap 'echo "échec ligne $LINENO" >&2' ERR
cd "$(dirname "$0")/.."
WRANGLER="npx --no-install wrangler"
DB_NAME="gestion-locative"
KV_TITLE="gestion-locative-oauth"

secret() { # secret <élément> <champ>
  local v
  for vault in "Telos-OS Agent" "Telos-OS Ajouts"; do
    v="$(op read --no-newline "op://$vault/$1/$2" 2>/dev/null)" && [ -n "$v" ] && { printf '%s' "$v"; return 0; }
  done
  return 1
}
need() { secret "$1" "$2" || { echo "élément 1Password introuvable : « $1 » (champ $2)" >&2; exit 1; }; }
ensure_generated() {
  secret "$1" password >/dev/null || op item create --vault "Telos-OS Ajouts" --category password --title "$1" \
    --generate-password='40,letters,digits' >/dev/null
  need "$1" password
}

CI_MODE=0
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && ! command -v op >/dev/null; then CI_MODE=1; fi
if [ "$CI_MODE" = 0 ]; then
  export CLOUDFLARE_API_TOKEN="$(need Cloudflare credential)"
  export CLOUDFLARE_ACCOUNT_ID="$(need Cloudflare account_id)"
fi
CF="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID"
cf() { curl -sf -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'content-type: application/json' "$@"; }
py() { python3 -c "import sys,json; d=json.load(sys.stdin); $1"; }

echo "→ base D1 et espace KV" >&2
DB_ID="$(cf "$CF/d1/database?name=$DB_NAME" | py "print(next((x['uuid'] for x in d['result'] if x['name']=='$DB_NAME'),''))")"
[ -n "$DB_ID" ] || DB_ID="$(cf -X POST "$CF/d1/database" -d "{\"name\":\"$DB_NAME\",\"primary_location_hint\":\"weur\"}" | py "print(d['result']['uuid'])")"
COFFRE_NAME="gestion-locative-coffre"   # coffre des documents (LIFE-226)
COFFRE_ID="$(cf "$CF/d1/database?name=$COFFRE_NAME" | py "print(next((x['uuid'] for x in d['result'] if x['name']=='$COFFRE_NAME'),''))")"
[ -n "$COFFRE_ID" ] || COFFRE_ID="$(cf -X POST "$CF/d1/database" -d "{\"name\":\"$COFFRE_NAME\",\"primary_location_hint\":\"weur\"}" | py "print(d['result']['uuid'])")"
KV_ID="$(cf "$CF/storage/kv/namespaces?per_page=100" | py "print(next((n['id'] for n in d['result'] if n['title']=='$KV_TITLE'),''))")"
[ -n "$KV_ID" ] || KV_ID="$(cf -X POST "$CF/storage/kv/namespaces" -d "{\"title\":\"$KV_TITLE\"}" | py "print(d['result']['id'])")"
python3 - "$DB_ID" "$KV_ID" "$COFFRE_ID" <<'PY'
import re, sys
s = open("wrangler.toml").read()
s = re.sub(r'(database_name = "gestion-locative"\ndatabase_id = )"[^"]*"', rf'\1"{sys.argv[1]}"', s)
s = re.sub(r'(database_name = "gestion-locative-coffre"\ndatabase_id = )"[^"]*"', rf'\1"{sys.argv[3]}"', s)
s = re.sub(r'(\[\[kv_namespaces\]\][^\[]*?\nid = )"[^"]*"', rf'\1"{sys.argv[2]}"', s, flags=re.S)
open("wrangler.toml", "w").write(s)
PY

echo "→ migrations" >&2
$WRANGLER d1 migrations apply "$DB_NAME" --remote >&2
$WRANGLER d1 migrations apply "$COFFRE_NAME" --remote >&2

if [ "${1:-}" = "--seed" ]; then
  echo "→ chargement initial" >&2
  mkdir -p seed
  node scripts/seed.mjs "${2:-../telos-os}" > seed/seed.sql
  $WRANGLER d1 execute "$DB_NAME" --remote --file seed/seed.sql >&2
fi

echo "→ Worker" >&2
$WRANGLER deploy --minify >&2

if [ "$CI_MODE" = 0 ]; then
  echo "→ secrets du Worker" >&2
  TMP="$(mktemp)"; chmod 600 "$TMP"; trap 'rm -f "$TMP"' EXIT
  export LOGIN="$(ensure_generated "Gestion locative MCP login")" LINK="$(ensure_generated "gestion-locative-doc-link-secret")"
  export AGENT="$(ensure_generated "gestion-locative-agent-token")"
  export GCID="$(need google-oauth-app username)" GCS="$(need google-oauth-app credential)" RT_IMMO="$(need google-immo refresh_token)"
  for org in ancely:qonto-lmnp-ancely causses:qonto-lmnp-causses amouroux:qonto-lmnp-amouroux; do
    id="${org%%:*}"; item="${org#*:}"
    export "Q_${id}=$(need "$item" username):$(need "$item" credential)"
  done
  export EB_APP="$(need "Enable Banking APi" application_id)"
  export EB_KEY="$(need "Enable Banking APi" "$EB_APP.pem")"
  python3 - "$TMP" <<'PY'
import json, os, sys
e = os.environ
json.dump({
    "LOGIN_PASSPHRASE": e["LOGIN"], "DOC_LINK_SECRET": e["LINK"], "AGENT_TOKEN": e["AGENT"],
    "GOOGLE_CLIENT_ID": e["GCID"], "GOOGLE_CLIENT_SECRET": e["GCS"], "GOOGLE_REFRESH_TOKEN_IMMO": e["RT_IMMO"],
    "QONTO_KEYS": json.dumps({k[2:]: v for k, v in e.items() if k.startswith("Q_")}),
    "ENABLE_BANKING_APP_ID": e["EB_APP"].strip(), "ENABLE_BANKING_KEY": e["EB_KEY"],
}, open(sys.argv[1], "w"))
PY
  $WRANGLER secret bulk "$TMP" >/dev/null
fi
echo '{"deploy":"ok"}'
