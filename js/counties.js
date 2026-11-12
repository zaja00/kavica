// =====================================================================
//  Gradovi i županije
//  U kojoj je županiji kafić?
//  1) ako ima GPS -> točka u granicama županije
//  2) inače po upisanom gradu (popis ispod)
//  Nepoznat grad = kafić se ne boji na karti (dodajte mu lokaciju).
// =====================================================================
import { COUNTIES } from './hrmap.js';

/** Gradovi, mjesta i otoci po županijama (ispravno napisani, za prijedloge). */
const CITIES_BY_COUNTY = {
  '01': 'Velika Gorica|Samobor|Zaprešić|Dugo Selo|Jastrebarsko|Ivanić-Grad|Vrbovec|Sveta Nedelja|Sveti Ivan Zelina|Stupnik|Bregana|Rugvica|Brdovec',
  '02': 'Krapina|Zabok|Oroslavje|Donja Stubica|Zlatar|Pregrada|Klanjec|Stubičke Toplice|Tuhelj|Marija Bistrica',
  '03': 'Sisak|Petrinja|Kutina|Novska|Glina|Hrvatska Kostajnica|Popovača|Topusko',
  '04': 'Karlovac|Ogulin|Duga Resa|Slunj|Ozalj|Rakovica|Plitvička Jezera',
  '05': 'Varaždin|Ivanec|Lepoglava|Ludbreg|Novi Marof|Varaždinske Toplice',
  '06': 'Koprivnica|Križevci|Đurđevac',
  '07': 'Bjelovar|Daruvar|Garešnica|Grubišno Polje|Čazma',
  '08': 'Rijeka|Opatija|Crikvenica|Kraljevica|Bakar|Kastav|Novi Vinodolski|Delnice|Vrbovsko|Čabar|Matulji|Lovran|Ičići|Volosko|Selce|Krk|Malinska|Omišalj|Baška|Punat|Njivice|Vrbnik|Cres|Mali Lošinj|Veli Lošinj|Rab|Lopar|Kostrena|Viškovo|Fužine|Lokve',
  '09': 'Gospić|Otočac|Senj|Novalja|Korenica|Udbina|Perušić',
  '10': 'Virovitica|Slatina|Orahovica',
  '11': 'Požega|Pakrac|Lipik|Pleternica|Kutjevo|Velika',
  '12': 'Slavonski Brod|Nova Gradiška',
  '13': 'Zadar|Biograd na Moru|Nin|Pag|Benkovac|Obrovac|Sukošan|Bibinje|Petrčane|Vir|Preko|Ugljan|Pašman|Sali|Silba|Olib|Privlaka|Posedarje|Starigrad|Kolan|Povljana|Sveti Filip i Jakov|Turanj',
  '14': 'Osijek|Đakovo|Valpovo|Belišće|Našice|Donji Miholjac|Beli Manastir|Bilje|Darda',
  '15': 'Šibenik|Knin|Vodice|Skradin|Drniš|Primošten|Tisno|Murter|Pirovac|Rogoznica|Zlarin|Prvić|Jezera|Brodarica|Grebaštica',
  '16': 'Vukovar|Vinkovci|Županja|Ilok|Otok',
  '17': 'Split|Solin|Kaštela|Trogir|Omiš|Makarska|Sinj|Imotski|Vrgorac|Trilj|Podstrana|Stobreč|Žrnovnica|Seget|Okrug|Čiovo|Marina|Baška Voda|Brela|Tučepi|Podgora|Igrane|Drvenik|Gradac|Hvar|Stari Grad|Jelsa|Vrboska|Sućuraj|Brač|Supetar|Bol|Milna|Postira|Pučišća|Sutivan|Selca|Sumartin|Vis|Komiža|Šolta|Grohote|Stomorska|Nečujam|Dugi Rat|Jesenice|Klis|Dugopolje|Muć|Vrlika|Kaštel Sućurac|Kaštel Gomilica|Kaštel Kambelovac|Kaštel Lukšić|Kaštel Stari|Kaštel Novi|Kaštel Štafilić|Zagvozd|Šestanovac',
  '18': 'Pula|Rovinj|Poreč|Umag|Labin|Pazin|Buzet|Novigrad|Vodnjan|Medulin|Fažana|Vrsar|Motovun|Grožnjan|Rabac|Banjole|Premantura|Tar|Funtana|Savudrija|Oprtalj|Bale|Ližnjan|Svetvinčenat',
  '19': 'Dubrovnik|Korčula|Ploče|Metković|Opuzen|Ston|Cavtat|Mljet|Lastovo|Lumbarda|Orebić|Vela Luka|Blato|Slano|Mokošica|Lopud|Koločep|Šipan|Pelješac|Komarna|Mlini|Srebreno',
  '20': 'Čakovec|Prelog|Mursko Središće|Sveti Martin na Muri|Nedelišće|Kotoriba',
  '21': 'Zagreb|Sesvete',
};

/** Drugi zapisi istog mjesta -> ispravno ime. */
const ALIASES = {
  'biograd': 'Biograd na Moru', 'kastel': 'Kaštela', 'losinj': 'Mali Lošinj', 'plitvice': 'Plitvička Jezera',
  'zelina': 'Sveti Ivan Zelina', 'ivanic grad': 'Ivanić-Grad', 'sv. filip i jakov': 'Sveti Filip i Jakov',
  'sv. martin na muri': 'Sveti Martin na Muri', 'starigrad paklenica': 'Starigrad', 'dugi otok': 'Sali',
  'istra': null, 'novi zagreb': 'Zagreb',
};

/** mala slova, bez kvačica i viška razmaka */
export function norm(text) {
  return (text || '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Svi gradovi: [{ name, county, key }] */
export const CITIES = [];
const BY_KEY = new Map();
for (const [county, list] of Object.entries(CITIES_BY_COUNTY)) {
  for (const name of list.split('|')) {
    const key = norm(name);
    if (BY_KEY.has(key)) continue;
    const c = { name, county, key };
    CITIES.push(c);
    BY_KEY.set(key, c);
  }
}
CITIES.sort((a, b) => a.name.localeCompare(b.name, 'hr'));

/** Ispravno ime grada za upisani tekst ("sibenik " -> "Šibenik"), ili null. */
export function canonicalCity(text) {
  const k = norm(text);
  if (!k) return null;
  if (BY_KEY.has(k)) return BY_KEY.get(k).name;
  if (k in ALIASES) return ALIASES[k];
  const first = norm(k.split(/[,(]/)[0]);
  if (BY_KEY.has(first)) return BY_KEY.get(first).name;
  return null;
}

/**
 * Prijedlozi dok se piše (od 2 slova).
 * Prvo gradovi koji počinju tako, pa oni gdje neka riječ počinje tako.
 * extra = gradovi koje ste već upisivali (i oni izvan popisa).
 */
export function suggestCities(text, extra = [], limit = 6) {
  const q = norm(text);
  if (q.length < 2) return [];
  const used = extra.filter(Boolean);
  const usedKeys = new Set(used.map(norm));
  const pool = [...CITIES.map((c) => c.name)];
  for (const e of used) {
    if (!pool.some((n) => norm(n) === norm(e))) pool.push(e);
  }
  // drugi zapisi (biograd -> Biograd na Moru), tek od 4 slova
  const fromAlias = Object.entries(ALIASES)
    .filter(([k, v]) => v && (k === q || (q.length >= 4 && k.startsWith(q))))
    .map(([, v]) => v);
  const rank = (name) => {
    const k = norm(name);
    let r = BIG.indexOf(k);
    if (r < 0) r = 500 + name.length;
    if (usedKeys.has(k)) r -= 1000; // gradovi koje ste već upisivali idu gore
    return r;
  };
  const exact = [];
  const starts = [];
  const words = [];
  for (const name of pool) {
    const k = norm(name);
    if (k === q) exact.push(name);
    else if (k.startsWith(q)) starts.push(name);
    else if (k.split(/[\s-]+/).some((w) => w.startsWith(q))) words.push(name);
  }
  const byRank = (a, b) => rank(a) - rank(b) || a.localeCompare(b, 'hr');
  const out = [];
  for (const n of [...exact, ...fromAlias, ...starts.sort(byRank), ...words.sort(byRank)]) {
    if (!out.includes(n)) out.push(n);
  }
  return out.slice(0, limit);
}

/** Veći i češći gradovi prvi u prijedlozima. */
const BIG = ['zagreb', 'split', 'rijeka', 'osijek', 'zadar', 'pula', 'slavonski brod', 'karlovac', 'varazdin',
  'sibenik', 'sisak', 'velika gorica', 'vinkovci', 'vukovar', 'dubrovnik', 'bjelovar', 'koprivnica', 'pozega',
  'cakovec', 'samobor', 'kastela', 'solin', 'trogir', 'makarska', 'sinj', 'omis', 'rovinj', 'porec', 'umag',
  'opatija', 'hvar', 'supetar', 'bol', 'korcula', 'krk', 'mali losinj', 'rab', 'pag', 'novalja', 'biograd na moru',
  'vodice', 'primosten', 'cavtat', 'podstrana', 'stobrec', 'stari grad', 'jelsa', 'vis', 'imotski', 'knin', 'gospic',
  'dakovo', 'zapresic', 'krapina', 'labin', 'pazin', 'novigrad', 'medulin', 'crikvenica'];

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/** Županija za GPS točku (ili null ako je izvan Hrvatske). */
export function countyOfPoint(lat, lng) {
  for (const c of COUNTIES) {
    if (c.poly.some((ring) => inRing(lng, lat, ring))) return c.id;
  }
  // točka na obali ili uz granicu (karta je pojednostavljena):
  // najbliži rub županije u krugu od ~7 km
  let best = null;
  let bestD = 0.065 * 0.065;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const c of COUNTIES) {
    for (const ring of c.poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const d = segDist2((lng) * k, lat, ring[j][0] * k, ring[j][1], ring[i][0] * k, ring[i][1]);
        if (d < bestD) { bestD = d; best = c.id; }
      }
    }
  }
  return best;
}

/** Županija za grad (ili null). */
export function countyOfCity(city) {
  const name = canonicalCity(city);
  return name ? BY_KEY.get(norm(name)).county : null;
}

/** Županija kafića: prvo GPS, onda grad. */
export function countyOfPlace(place) {
  if (typeof place?.lat === 'number' && typeof place?.lng === 'number') {
    const byGps = countyOfPoint(place.lat, place.lng);
    if (byGps) return byGps;
  }
  return countyOfCity(place?.city);
}

export const countyName = (id) => COUNTIES.find((c) => c.id === id)?.name || '';
