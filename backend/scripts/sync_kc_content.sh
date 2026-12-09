#!/bin/sh
# Copiaza memory/ si docs/ din radacina repo in backend/kc_content/ (Knowledge Center).
# Vercel (Root Directory=backend) impacheteaza doar backend/, deci snapshot-ul se comite.
# Rulare: sh backend/scripts/sync_kc_content.sh  (din radacina repo), apoi git add backend/kc_content
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="$ROOT/backend/kc_content"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$ROOT/memory" "$DEST/memory"
cp -R "$ROOT/docs" "$DEST/docs"
rm -rf "$DEST/docs/migrare-vercel"
echo "KC snapshot: $(du -sh "$DEST" | cut -f1) in $DEST"
