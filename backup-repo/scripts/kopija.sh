#!/usr/bin/env bash
# =====================================================================
#  KAVICA – sigurnosna kopija
#  Prijavi se zajedničkim računom, preuzmi kafiće, posjete, želje i
#  troškove i spremi
#  ih u kopije/ kao JSON. Usput "probudi" Supabase (da se ne uspava).
#
#  Potrebno (GitHub -> Settings -> Secrets and variables -> Actions):
#    SUPABASE_URL, SUPABASE_ANON_KEY, KAVICA_EMAIL, KAVICA_PASSWORD
# =====================================================================
set -euo pipefail

for v in SUPABASE_URL SUPABASE_ANON_KEY KAVICA_EMAIL KAVICA_PASSWORD; do
  if [ -z "${!v:-}" ]; then
    echo "::error::Nedostaje tajna $v (Settings → Secrets and variables → Actions)."
    exit 1
  fi
done

URL="${SUPABASE_URL%/}"
OUT="${KOPIJE_DIR:-kopije}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# ---- 1) prijava ------------------------------------------------------
jq -n --arg e "$KAVICA_EMAIL" --arg p "$KAVICA_PASSWORD" '{email: $e, password: $p}' > "$WORK/login.json"
HTTP=$(curl -sS -o "$WORK/token.json" -w '%{http_code}' -X POST \
  "$URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  --data-binary @"$WORK/login.json")
if [ "$HTTP" != "200" ]; then
  echo "::error::Prijava nije uspjela (HTTP $HTTP). Provjeri KAVICA_EMAIL i KAVICA_PASSWORD."
  jq -r '.msg // .error_description // .message // .' "$WORK/token.json" 2>/dev/null || true
  exit 1
fi
TOKEN=$(jq -r '.access_token // empty' "$WORK/token.json")
[ -n "$TOKEN" ] || { echo "::error::Supabase nije vratio token."; exit 1; }

# ---- 2) preuzmi tablicu u dijelovima po 1000 redova ------------------
fetch_all() {
  local table="$1" pk="${2:-id}" offset=0 page=1000 n
  echo '[]' > "$WORK/$table.json"
  while :; do
    HTTP=$(curl -sS -o "$WORK/part.json" -w '%{http_code}' \
      "$URL/rest/v1/$table?select=*&order=created_at.asc,$pk.asc&limit=$page&offset=$offset" \
      -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN")
    if [ "$HTTP" != "200" ]; then
      echo "::error::Čitanje tablice $table nije uspjelo (HTTP $HTTP)."
      cat "$WORK/part.json"; echo
      exit 1
    fi
    jq -e 'type == "array"' "$WORK/part.json" > /dev/null || { echo "::error::Neočekivan odgovor za $table."; exit 1; }
    jq -s '.[0] + .[1]' "$WORK/$table.json" "$WORK/part.json" > "$WORK/merged.json"
    mv "$WORK/merged.json" "$WORK/$table.json"
    n=$(jq 'length' "$WORK/part.json")
    [ "$n" -lt "$page" ] && break
    offset=$((offset + page))
  done
}
fetch_all places
fetch_all visits
fetch_all wishes
fetch_all expenses
fetch_all people key
fetch_all groups key

# ---- 3) spremi --------------------------------------------------------
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
DAY=$(date -u +%Y-%m-%d)
mkdir -p "$OUT"
jq -n --arg at "$NOW" \
  --slurpfile places "$WORK/places.json" --slurpfile visits "$WORK/visits.json" \
  --slurpfile wishes "$WORK/wishes.json" --slurpfile expenses "$WORK/expenses.json" \
  --slurpfile people "$WORK/people.json" --slurpfile groups "$WORK/groups.json" \
  '{aplikacija: "kavica", verzija: 3, spremljeno: $at,
    people: $people[0], groups: $groups[0],
    places: $places[0], visits: $visits[0], wishes: $wishes[0], expenses: $expenses[0]}' \
  > "$WORK/kopija.json"

NP=$(jq '.places | length' "$WORK/kopija.json")
NV=$(jq '.visits | length' "$WORK/kopija.json")
NW=$(jq '.wishes | length' "$WORK/kopija.json")
NE=$(jq '.expenses | length' "$WORK/kopija.json")
NO=$(jq '.people | length' "$WORK/kopija.json")

# Zaštita: ako je baza odjednom prazna, a zadnja kopija nije, NE prepisuj zadnju
# (da se dobra kopija ne zamijeni praznom nakon slučajnog brisanja).
if [ -f "$OUT/zadnja.json" ] && [ "$NP" -eq 0 ]; then
  OLD=$(jq '.places | length' "$OUT/zadnja.json" 2>/dev/null || echo 0)
  if [ "$OLD" -gt 0 ]; then
    cp "$WORK/kopija.json" "$OUT/prazna-$DAY.json"
    echo "::warning::Baza je prazna, a zadnja kopija ima $OLD kafića. zadnja.json NIJE prepisana."
    echo "$NOW · UPOZORENJE: baza prazna, zadnja kopija sačuvana" > "$OUT/zadnje-pokretanje.txt"
    exit 0
  fi
fi

cp "$WORK/kopija.json" "$OUT/$DAY.json"
cp "$WORK/kopija.json" "$OUT/zadnja.json"
echo "$NOW · osoba: $NO · kafića: $NP · posjeta: $NV · želja: $NW · troškova: $NE" > "$OUT/zadnje-pokretanje.txt"

# čuvaj zadnjih 60 dnevnih kopija (oko pola godine uz 2 kopije tjedno)
ls -1 "$OUT"/20[0-9][0-9]-[0-9][0-9]-[0-9][0-9].json 2>/dev/null | sort | head -n -60 | xargs -r rm -f

echo "Kopija spremljena: $NP kafića, $NV posjeta, $NW želja, $NE troškova."
