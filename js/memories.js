// =====================================================================
//  Uspomene – pregled jednog mjeseca (čista logika, bez sučelja)
//  Posjeti su podijeljeni po tome tko je bio: Žaja / Zajedno / Marijana.
//  Zajedno = samo posjeti označeni "Zajedno" (nikad solo posjeti).
// =====================================================================

export const MONTH_NAMES = ['Siječanj', 'Veljača', 'Ožujak', 'Travanj', 'Svibanj', 'Lipanj',
  'Srpanj', 'Kolovoz', 'Rujan', 'Listopad', 'Studeni', 'Prosinac'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round2 = (n) => Math.round(n * 100) / 100;

/** '2026-11' -> 'Studeni 2026.' */
export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}.`;
}

/** Je li tekst ispravan mjesec 'YYYY-MM'. */
export const isMonthKey = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');

/** Svi mjeseci u kojima postoji posjet ili trošak, najnoviji prvi. */
export function monthKeys(visits, expenses) {
  const set = new Set();
  for (const v of visits) if (v.visit_date) set.add(v.visit_date.slice(0, 7));
  for (const e of expenses) if (e.spent_on) set.add(e.spent_on.slice(0, 7));
  return [...set].sort().reverse();
}

/** Kratki zbroj po mjesecima u jednom prolazu: Map('2026-11' -> {visitCount, placeCount, spent}), najnoviji prvi. */
export function monthSummaries(visits, expenses) {
  const acc = new Map();
  const get = (ym) => {
    if (!acc.has(ym)) acc.set(ym, { visitCount: 0, places: new Set(), spent: 0 });
    return acc.get(ym);
  };
  for (const v of visits) {
    if (!v.visit_date) continue;
    const r = get(v.visit_date.slice(0, 7));
    r.visitCount += 1;
    r.places.add(v.place_id);
    if (isNum(v.amount) && v.amount > 0) r.spent += v.amount;
  }
  for (const e of expenses) {
    if (!e.spent_on || !(isNum(e.amount) && e.amount > 0)) continue;
    get(e.spent_on.slice(0, 7)).spent += e.amount;
  }
  return new Map([...acc.keys()].sort().reverse().map((k) => {
    const r = acc.get(k);
    return [k, { visitCount: r.visitCount, placeCount: r.places.size, spent: round2(r.spent) }];
  }));
}

/**
 * Sve za jedan mjesec.
 * @param {object} o
 * @param {string} o.ym           '2026-11'
 * @param {Array}  o.places
 * @param {Array}  o.visits
 * @param {Array}  o.expenses
 * @param {Array<string>} o.whoKeys   redoslijed grupa, npr. ['zaja','zajedno','marijana']
 * @param {(row) => string} o.whoOf
 * @param {(visit) => number|null} o.scoreOf
 */
export function buildMonth({ ym, places, visits, expenses, whoKeys, whoOf, scoreOf }) {
  const placeOf = new Map(places.map((p) => [p.id, p]));
  const byDate = (a, b) => (a.date + a.created).localeCompare(b.date + b.created);

  // prvi posjet ikad za svaki kafić -> "novi kafići" ovog mjeseca
  const firstVisit = new Map();
  for (const v of visits) {
    const cur = firstVisit.get(v.place_id);
    if (!cur || v.visit_date < cur) firstVisit.set(v.place_id, v.visit_date);
  }

  const items = visits
    .filter((v) => (v.visit_date || '').startsWith(ym))
    .map((v) => {
      const p = placeOf.get(v.place_id);
      return {
        id: v.id,
        place_id: v.place_id,
        name: p?.name || 'Obrisan kafić',
        city: p?.city || '',
        date: v.visit_date,
        created: v.created_at || '',
        who: whoOf(v),
        score: scoreOf(v),
        ratings: v.ratings || {},
        note: v.note || '',
        amount: isNum(v.amount) && v.amount > 0 ? v.amount : null,
      };
    })
    .sort(byDate);

  const extras = expenses
    .filter((e) => (e.spent_on || '').startsWith(ym) && isNum(e.amount) && e.amount > 0)
    .map((e) => ({
      id: e.id,
      date: e.spent_on,
      created: e.created_at || '',
      who: whoOf(e),
      amount: e.amount,
      note: e.note || '',
      place: e.place_id ? placeOf.get(e.place_id)?.name || '' : '',
    }))
    .sort(byDate);

  const groups = whoKeys.map((key) => {
    const list = items.filter((i) => i.who === key);
    const ex = extras.filter((e) => e.who === key);
    const spent = round2(list.reduce((a, i) => a + (i.amount || 0), 0) + ex.reduce((a, e) => a + e.amount, 0));
    return { key, items: list, count: list.length, places: new Set(list.map((i) => i.place_id)).size, spent };
  });

  // najbolji posjet mjeseca (najviša ocjena; kod iste ocjene raniji)
  let best = null;
  for (const i of items) if (isNum(i.score) && (!best || i.score > best.score)) best = i;

  const newPlaceIds = [...new Set(items.map((i) => i.place_id))]
    .filter((id) => (firstVisit.get(id) || '').startsWith(ym));

  const cityCount = new Map();
  for (const i of items) {
    const c = (i.city || '').trim();
    if (c) cityCount.set(c, (cityCount.get(c) || 0) + 1);
  }
  const cities = [...cityCount].map(([city, n]) => ({ city, n }))
    .sort((a, b) => b.n - a.n || a.city.localeCompare(b.city, 'hr'));

  const spent = round2(items.reduce((a, i) => a + (i.amount || 0), 0) + extras.reduce((a, e) => a + e.amount, 0));

  return {
    ym,
    label: monthLabel(ym),
    items,
    extras,
    groups,
    best,
    visitCount: items.length,
    placeCount: new Set(items.map((i) => i.place_id)).size,
    newPlaces: newPlaceIds.map((id) => placeOf.get(id)?.name || 'Obrisan kafić'),
    cities,
    spent,
    empty: !items.length && !extras.length,
  };
}
