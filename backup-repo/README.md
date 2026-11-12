# Kavica – kopije (PRIVATNI repozitorij)

Ovdje se **dvaput tjedno sama sprema kopija** svih kafića, ocjena, želja i troškova iz Kavice
(ponedjeljkom i četvrtkom ujutro). Isto pokretanje usput "probudi" Supabase, pa se
besplatna baza ne uspava.

> Ovaj repozitorij mora biti **Private**, jer su u njemu vaši podaci.

## Postavljanje (jednom, ~5 minuta)

1. Na GitHubu napravi novi repozitorij, npr. `kavica-kopije`, i odaberi **Private**.
2. Ubaci u njega sve iz ove mape (`backup-repo`): `README.md`, mapu `scripts/` i mapu `.github/`.
   - Mapa `.github` počinje točkom i neki je preglednici sakriju kod povlačenja.
     Ako se nakon učitavanja ne vidi, napravi datoteke ručno:
     **Add file → Create new file**, u ime upiši `.github/workflows/kopija.yml`,
     zalijepi sadržaj i spremi. Isto ponovi za `.github/workflows/vrati-kopiju.yml`.
3. **Settings → Secrets and variables → Actions → New repository secret**. Dodaj ove 4 tajne:

   | Ime | Vrijednost |
   |---|---|
   | `SUPABASE_URL` | isto kao u `js/config.js` (npr. `https://abcd.supabase.co`) |
   | `SUPABASE_ANON_KEY` | isto kao u `js/config.js` |
   | `KAVICA_EMAIL` | email zajedničkog računa (isto kao `SHARED_EMAIL`) |
   | `KAVICA_PASSWORD` | `kavica` |

4. Otvori **Actions**. Ako piše da su workflowi isključeni, klikni da ih uključiš.
5. Isprobaj odmah: **Actions → Kavica kopija → Run workflow**. Za minutu se pojavi zelena kvačica
   i mapa `kopije/` s datotekama.

## Što se sprema

- `kopije/zadnja.json`: uvijek najnovija kopija.
- `kopije/GGGG-MM-DD.json`: kopija za taj dan. Čuva se zadnjih 60 (oko pola godine).
- `kopije/zadnje-pokretanje.txt`: kad je zadnji put pokrenuto i koliko je čega spremljeno.

Ako je baza odjednom potpuno prazna, a kopija nije, `zadnja.json` se **ne prepisuje**
(sprema se kao `prazna-…json`). Tako slučajno brisanje ne uništi dobru kopiju.

## Vraćanje kopije (ako se nešto slučajno obriše)

**Actions → Kavica vrati kopiju → Run workflow**
- `datoteka`: ostavi `kopije/zadnja.json` ili upiši neki datum, npr. `kopije/2026-10-27.json`
- `potvrda`: upiši `VRATI`

Što se dogodi:
- obrisani kafići, posjeti, želje i troškovi se vrate;
- promijenjeni se vrate na stanje iz kopije;
- ono što je dodano nakon kopije **ostaje**, jer se ništa ne briše.

## Besplatno?

Da. Privatni repozitoriji imaju 2000 besplatnih minuta GitHub Actions mjesečno, a ovo troši
manje od 10 minuta mjesečno.

GitHub isključi zakazane workflowe ako se u repozitoriju 60 dana ništa ne dogodi. Ova kopija
svaki put sprema `zadnje-pokretanje.txt`, pa se u repozitoriju stalno nešto događa. Ako ti ipak
ikad stigne email da je workflow isključen, samo ga u **Actions** ponovno uključi.
