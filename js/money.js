// =====================================================================
//  Novčanik – izračuni (čista logika, bez sučelja)
//  Troškovi = iznosi uz posjete + zasebni troškovi.
//  Tjedan počinje ponedjeljkom. Sve u eurima.
// =====================================================================

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** "4,50" / "4.5" / " 12 € " -> 4.5 / 12; prazno -> null; krivo -> NaN */
export function parseAmount(text) {
  let t = String(text ?? '').replace(/€|eur/gi, '').replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  if (t.endsWith('.')) t = t.slice(0, -1);   // "5," -> 5
  if (t.startsWith('.')) t = '0' + t;        // ",5" -> 0,5
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const n = Math.round(Number(t) * 100) / 100;
  return n;
}

/** 4.5 -> "4,50 €" */
export function fmtEur(n) {
  if (!isNum(n)) return '–';
  return n.toLocaleString('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

/** Za polje forme: 4.5 -> "4,50" */
export function amountInputValue(n) {
  return isNum(n) ? n.toFixed(2).replace('.', ',') : '';
}

/** Spoji posjete i zasebne troškove u jedan popis stavki. */
export function moneyEntries(visits, expenses) {
  const out = [];
  for (const v of visits) {
    if (isNum(v.amount) && v.amount > 0) {
      out.push({ kind: 'visit', id: v.id, date: v.visit_date, amount: v.amount, place_id: v.place_id, note: null, who: v.who || 'zajedno', created_at: v.created_at || '' });
    }
  }
  for (const e of expenses) {
    if (isNum(e.amount) && e.amount > 0) {
      out.push({ kind: 'expense', id: e.id, date: e.spent_on, amount: e.amount, place_id: e.place_id || null, note: e.note || null, who: e.who || 'zajedno', created_at: e.created_at || '' });
    }
  }
  return out.sort((a, b) => (b.date + b.created_at).localeCompare(a.date + a.created_at));
}

/** Granice razdoblja (uključivo) za zadani dan. */
export function periodBounds(todayIso) {
  const [y, m, d] = todayIso.split('-').map(Number);
  const today = new Date(y, m - 1, d);
  const dow = (today.getDay() + 6) % 7; // pon = 0
  const weekStart = new Date(y, m - 1, d - dow);
  const weekEnd = new Date(y, m - 1, d - dow + 6);
  return {
    week: [iso(weekStart), iso(weekEnd)],
    month: [`${y}-${pad(m)}-01`, iso(new Date(y, m, 0))],
    year: [`${y}-01-01`, `${y}-12-31`],
  };
}

const sum = (list) => Math.round(list.reduce((a, e) => a + e.amount, 0) * 100) / 100;
const inRange = (e, [a, b]) => e.date >= a && e.date <= b;

/** Zbrojevi: tjedan, mjesec, godina, ukupno (+ broj stavki). */
export function totals(entries, todayIso) {
  const b = periodBounds(todayIso);
  const pick = (r) => entries.filter((e) => inRange(e, r));
  return {
    day: sum(pick([todayIso, todayIso])),
    week: sum(pick(b.week)),
    month: sum(pick(b.month)),
    year: sum(pick(b.year)),
    all: sum(entries),
    count: entries.length,
  };
}

const MONTHS_SHORT = ['sij', 'velj', 'ožu', 'tra', 'svi', 'lip', 'srp', 'kol', 'ruj', 'lis', 'stu', 'pro'];

/** Zadnjih n mjeseci (najstariji prvi): [{ key: '2026-11', label: 'stu', total }] */
export function lastMonths(entries, todayIso, n = 6) {
  const [y, m] = todayIso.split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    out.push({ key, label: MONTHS_SHORT[d.getMonth()], year: d.getFullYear(), total: sum(entries.filter((e) => e.date.startsWith(key))) });
  }
  return out;
}

/** Gdje najviše trošite: [{ place_id, total, count, avg }] sortirano padajuće. */
export function byPlace(entries) {
  const map = new Map();
  for (const e of entries) {
    if (!e.place_id) continue;
    const r = map.get(e.place_id) || { place_id: e.place_id, total: 0, count: 0 };
    r.total += e.amount;
    r.count += 1;
    map.set(e.place_id, r);
  }
  return [...map.values()]
    .map((r) => ({ ...r, total: Math.round(r.total * 100) / 100, avg: Math.round((r.total / r.count) * 100) / 100 }))
    .sort((a, b) => b.total - a.total);
}

/** Prosječni iznos po posjetu (samo posjeti s upisanim iznosom). */
export function avgPerVisit(entries) {
  const v = entries.filter((e) => e.kind === 'visit');
  return v.length ? Math.round((sum(v) / v.length) * 100) / 100 : null;
}
