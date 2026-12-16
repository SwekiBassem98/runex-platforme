#!/usr/bin/env bash
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo '::error::Secret PRODUCTION_DIRECT_DATABASE_URL absent.' >&2
  exit 1
fi
case "$DATABASE_URL" in
  *-pooler*) echo '::error::Utilisez une URL directe (sans -pooler).' >&2; exit 1 ;;
esac

if ! compteurs=$(docker run --rm --network host --env DATABASE_URL -v "$PWD/scripts:/scripts:ro" postgres:17 \
  sh -ec 'exec psql -X -Atq "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /scripts/apercu-purge-expediteurs-r10-r7.sql' 2>/dev/null); then
  echo '::error::Impossible de lire les compteurs de purge. Vérifiez la connexion et le schéma.' >&2
  exit 1
fi
if ! jq -e '.expediteurs == 2' >/dev/null <<< "$compteurs"; then
  echo '::error::L’aperçu doit trouver les deux expéditeurs avec leurs codes et adresses exacts.' >&2
  exit 1
fi
if ! jq -e '.comptes_non_portail == 0' >/dev/null <<< "$compteurs"; then
  echo '::error::Un compte lié possède un rôle hors portail expéditeur. Aucune purge autorisée.' >&2
  exit 1
fi
printf '%s\n' "$compteurs"
