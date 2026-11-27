#!/usr/bin/env bash
# =====================================================================
#  KAVICA – vraćanje kopije
#  Vrati osobe, zajedničke profile, kafiće, posjete, želje i troškove iz JSON kopije u bazu.
#  (Starije kopije bez želja i troškova isto rade.)
#  - Ono što postoji u kopiji, a nema ga u bazi -> ponovno se doda.
#  - Ono što postoji i u bazi -> vrati se na stanje iz kopije.
#  - Ono što je u bazi, a nema ga u kopiji -> OSTAJE (ništa se ne briše).
# =====================================================================
set -euo pipefail

FILE="${1:-kopije/zadnja.json}"
for v in SUPABASE_URL SUPABASE_ANON_KEY KAVICA_EMAIL KAVICA_PASSWORD; do
  [ -n "${!v:-}" ] || { echo "::error::Nedostaje tajna $v."; exit 1; }
done
[ -f "$FILE" ] || { echo "::error::Datoteka $FILE ne postoji."; exit 1; }
jq -e '.aplikacija == "kavica" and (.places | type == "array") and (.visits | type == "array")' "$FILE" > /dev/null \
  || { echo "::error::$FILE nije Kavica kopija."; exit 1; }

URL="${SUPABASE_URL%/}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

jq -n --arg e "$KAVICA_EMAIL" --arg p "$KAVICA_PASSWORD" '{email: $e, password: $p}' > "$WORK/login.json"
HTTP=$(curl -sS -o "$WORK/token.json" -w '%{http_code}' -X POST \
  "$URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  --data-binary @"$WORK/login.json")
[ "$HTTP" = "200" ] || { echo "::error::Prijava nije uspjela (HTTP $HTTP)."; exit 1; }
TOKEN=$(jq -r '.access_token // empty' "$WORK/token.json")
[ -n "$TOKEN" ] || { echo "::error::Supabase nije vratio token."; exit 1; }

upsert() {
  local table="$1" pk="${2:-id}" total i=0 batch=500
  total=$(jq ".$table // [] | length" "$FILE")
  while [ "$i" -lt "$total" ]; do
    jq ".$table[$i:$((i + batch))]" "$FILE" > "$WORK/batch.json"
    HTTP=$(curl -sS -o "$WORK/resp.json" -w '%{http_code}' -X POST \
      "$URL/rest/v1/$table?on_conflict=$pk" \
      -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
      -H "Content-Type: application/json" \
      -H "Prefer: resolution=merge-duplicates,return=minimal" \
      --data-binary @"$WORK/batch.json")
    case "$HTTP" in
      200|201|204) ;;
      *) echo "::error::Vraćanje tablice $table nije uspjelo (HTTP $HTTP)."; cat "$WORK/resp.json"; echo; exit 1 ;;
    esac
    i=$((i + batch))
  done
  echo "$table: vraćeno $total redova"
}

# prvo osobe i kafići, pa ostalo (posjet i trošak trebaju svoj kafić)
upsert people key
upsert groups key
upsert places
upsert visits
upsert wishes
upsert expenses
echo "Gotovo. Otvori Kavicu i provjeri."
