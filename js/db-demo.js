// =====================================================================
//  DEMO baza – sve se sprema u ovaj preglednik (localStorage).
//  Služi samo za isprobavanje izgleda i toka bez Supabasea.
//  Lozinka u demu: kavica
// =====================================================================
import { placeRow } from './db.js';

const KEY = 'kavica-demo-v8';
const UNLOCK_KEY = 'kavica-demo-unlocked-v2';
const DEMO_PASSWORD = 'kavica';

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* nema spremanja */ } }
function lsDel(k) { try { localStorage.removeItem(k); } catch { /* ništa */ } }

let memory = null;         // rezerva ako localStorage ne radi
let unlockedInMemory = false;

const uid = () => 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function seed() {
  const iso = (daysAgo) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const place = (id, name, city, tags, daysAgo, favorite = false, extra = {}) => ({
    id, ...placeRow({ name, city, tags, ...extra }), favorite, created_at: iso(daysAgo) + 'T09:00:00Z',
  });
  const visit = (id, placeId, daysAgo, ratings, amount = null, who = 'zajedno') => ({
    id, place_id: placeId, visit_date: iso(daysAgo), ratings, amount, who, created_at: iso(daysAgo) + 'T10:00:00Z',
  });
  const wish = (id, name, city, note, position) => ({
    id, name, city, note, position, created_at: iso(30) + 'T08:00:00Z',
  });
  const expense = (id, daysAgo, amount, note, placeId = null, who = 'zajedno') => ({
    id, spent_on: iso(daysAgo), amount, note, place_id: placeId, who, created_at: iso(daysAgo) + 'T12:00:00Z',
  });
  return {
    places: [
      place('p1', 'Kavana Mali Mir', 'Split', ['vani', 'unutra', 'tiho'], 40, true, { lat: 43.508133, lng: 16.440193 }),
      place('p2', 'Bar Riva', 'Split', ['vani', 'more'], 25, false, { address: 'Obala Hrvatskog narodnog preporoda' }),
      place('p3', 'Caffe Pod Murvom', 'Trogir', ['vani', 'parking'], 12),
      place('p4', 'Kava Kutak', 'Split', ['unutra', 'tiho'], 4),
      place('p5', 'Caffe Valdibora', 'Rovinj', ['vani', 'more'], 120),
      place('p6', 'Kavana Lav', 'Zagreb', ['unutra', 'tiho'], 80, false, { lat: 45.8131, lng: 15.9775 }),
      place('p7', 'Bar Pjaca', 'Hvar', ['vani', 'more'], 140),
      place('p8', 'Mlin Caffe', 'Osijek', ['vani', 'parking'], 60),
    ],
    visits: [
      visit('v0', 'p2', 150, { kava: 3, ambijent: 4 }, 9.5),
      visit('v00', 'p1', 95, { kava: 5, ambijent: 4 }, 6, 'marijana'),
      visit('v000', 'p3', 70, { kava: 4, usluga: 4 }, 7.2, 'zaja'),
      visit('v1', 'p1', 40, { kava: 5, ambijent: 4, usluga: 4, cijena: 4, uredenje: 5 }, 6.4),
      visit('v2', 'p1', 9, { kava: 5, ambijent: 5, usluga: 5, cijena: 4, uredenje: 5 }, 11.8),
      visit('v3', 'p2', 25, { kava: 3, ambijent: 5, lokacija: 5, cijena: 2 }, 14),
      visit('v4', 'p3', 12, { kava: 4, ambijent: 4, usluga: 3, lokacija: 3 }, 5.6, 'zaja'),
      visit('v5', 'p4', 4, { kava: 4, ambijent: 4, usluga: 5, cijena: 5, uredenje: 3 }, 4.8, 'marijana'),
      visit('v6', 'p2', 1, { kava: 4, ambijent: 5, lokacija: 5 }, 12.5),
      visit('v7', 'p5', 120, { kava: 4, ambijent: 5, lokacija: 5 }, 9),
      visit('v8', 'p6', 80, { kava: 5, ambijent: 4, usluga: 4 }, 7.6, 'zaja'),
      visit('v9', 'p6', 30, { kava: 5, ambijent: 5 }, 8.2),
      visit('v10', 'p7', 140, { kava: 3, ambijent: 5, lokacija: 5 }, 15),
      visit('v11', 'p8', 60, { kava: 4, usluga: 5 }, 5, 'marijana'),
    ],
    wishes: [
      wish('w1', 'Café Botanica', 'Split', 'Puno biljaka, kažu da imaju odličan matcha latte', 1),
      wish('w2', 'Kavana Lučica', 'Zadar', 'Za vikend izlet', 2),
      wish('w3', 'Bar Vidikovac', 'Hvar', 'Zalazak sunca ljeti', 3),
    ],
    expenses: [
      expense('e1', 2, 3.2, 'Kava za van', 'p4', 'zaja'),
      expense('e2', 18, 8.5, 'Kolači za doma', 'p1'),
      expense('e3', 55, 4, 'Kava na benzinskoj', null, 'marijana'),
    ],
  };
}

function load() {
  try {
    const raw = lsGet(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignoriraj */ }
  if (memory) return memory;
  const s = seed();
  save(s);
  return s;
}
function save(state) {
  memory = state;
  lsSet(KEY, JSON.stringify(state));
}

export function createDemoDb() {
  return {
    mode: 'demo',

    async isUnlocked() {
      return unlockedInMemory || lsGet(UNLOCK_KEY) === '1';
    },
    async unlock(password) {
      if (!password) throw new Error('Upiši lozinku.');
      if (password !== DEMO_PASSWORD) throw new Error('Kriva lozinka.');
      unlockedInMemory = true;
      lsSet(UNLOCK_KEY, '1');
    },
    async lock() {
      unlockedInMemory = false;
      lsDel(UNLOCK_KEY);
    },
    /** samo za demo */
    async demoReset() {
      lsDel(KEY);
      memory = null;
    },

    async loadAll() {
      const s = load();
      s.wishes ||= [];
      s.expenses ||= [];
      return {
        wishes: [...s.wishes].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)),
        expenses: [...s.expenses].sort((a, b) =>
          (b.spent_on + b.created_at).localeCompare(a.spent_on + a.created_at)
        ),
        places: [...s.places].sort((a, b) => a.name.localeCompare(b.name, 'hr')),
        visits: [...s.visits].sort((a, b) =>
          (b.visit_date + b.created_at).localeCompare(a.visit_date + a.created_at)
        ),
      };
    },

    // promjene iz druge kartice istog preglednika (kao "sinkronizacija")
    subscribe(cb) {
      const onStorage = (e) => { if (e.key === KEY) cb(); };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },

    async createPlace(p) {
      const s = load();
      const row = { id: uid(), ...placeRow(p), favorite: false, created_at: new Date().toISOString() };
      s.places.push(row);
      save(s);
      return row;
    },
    async updatePlace(id, p) {
      const s = load();
      const row = s.places.find((x) => x.id === id);
      if (row) Object.assign(row, placeRow(p));
      save(s);
    },
    async setFavorite(id, favorite) {
      const s = load();
      const row = s.places.find((x) => x.id === id);
      if (row) row.favorite = !!favorite;
      save(s);
    },
    async deletePlace(id) {
      const s = load();
      s.places = s.places.filter((x) => x.id !== id);
      s.visits = s.visits.filter((x) => x.place_id !== id);
      // trošak ostaje, samo više nije vezan uz kafić
      for (const e of s.expenses || []) if (e.place_id === id) e.place_id = null;
      save(s);
    },

    async createVisit(v) {
      const s = load();
      const row = {
        id: uid(), place_id: v.place_id, visit_date: v.visit_date, ratings: v.ratings,
        amount: v.amount ?? null, who: v.who || 'zajedno', created_at: new Date().toISOString(),
      };
      s.visits.push(row);
      save(s);
      return row;
    },
    async updateVisit(id, v) {
      const s = load();
      const row = s.visits.find((x) => x.id === id);
      if (row) Object.assign(row, { visit_date: v.visit_date, ratings: v.ratings, amount: v.amount ?? null, who: v.who || 'zajedno' });
      save(s);
    },
    async deleteVisit(visit) {
      const s = load();
      s.visits = s.visits.filter((x) => x.id !== visit.id);
      save(s);
    },

    // ---- lista želja ----
    async createWish(w) {
      const s = load();
      s.wishes ||= [];
      const last = Math.max(0, ...s.wishes.map((x) => x.position || 0));
      const row = { id: uid(), name: w.name, city: w.city || null, note: w.note || null, position: last + 1, created_at: new Date().toISOString() };
      s.wishes.push(row);
      save(s);
      return row;
    },
    async updateWish(id, w) {
      const s = load();
      const row = (s.wishes || []).find((x) => x.id === id);
      if (row) Object.assign(row, { name: w.name, city: w.city || null, note: w.note || null });
      save(s);
    },
    async deleteWish(id) {
      const s = load();
      s.wishes = (s.wishes || []).filter((x) => x.id !== id);
      save(s);
    },
    /** ids = novi redoslijed (prvi = 1.) */
    async reorderWishes(ids) {
      const s = load();
      ids.forEach((id, i) => {
        const row = (s.wishes || []).find((x) => x.id === id);
        if (row) row.position = i + 1;
      });
      save(s);
    },

    // ---- zasebni troškovi ----
    async createExpense(e) {
      const s = load();
      s.expenses ||= [];
      const row = { id: uid(), spent_on: e.spent_on, amount: e.amount, note: e.note || null, place_id: e.place_id || null, who: e.who || 'zajedno', created_at: new Date().toISOString() };
      s.expenses.push(row);
      save(s);
      return row;
    },
    async updateExpense(id, e) {
      const s = load();
      const row = (s.expenses || []).find((x) => x.id === id);
      if (row) Object.assign(row, { spent_on: e.spent_on, amount: e.amount, note: e.note || null, place_id: e.place_id || null, who: e.who || 'zajedno' });
      save(s);
    },
    async deleteExpense(id) {
      const s = load();
      s.expenses = (s.expenses || []).filter((x) => x.id !== id);
      save(s);
    },
  };
}
