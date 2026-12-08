// =====================================================================
//  Sloj za podatke. Aplikacija priča samo s ovim sučeljem, a postoje
//  dvije implementacije:
//   - Supabase (prava baza, sinkronizacija odmah između mobitela)
//   - Demo (sve u ovom pregledniku, za isprobavanje bez računa)
//  Demo se uključuje sam dok config.js nije popunjen, ili s ?demo u linku.
// =====================================================================
import { SUPABASE_URL, SUPABASE_ANON_KEY, SHARED_EMAIL } from './config.js';

const configured =
  SUPABASE_URL && !SUPABASE_URL.includes('YOUR-PROJECT') &&
  SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.includes('YOUR-ANON-KEY');

let wantsDemo = false;
try { wantsDemo = new URLSearchParams(location.search).has('demo'); } catch { /* ništa */ }

export const isDemo = wantsDemo || !configured;

export async function createDb() {
  if (isDemo) {
    const { createDemoDb } = await import('./db-demo.js');
    return createDemoDb();
  }
  return createSupabaseDb();
}

/** Samo stupci koje tablica places ima (ništa drugo ne ide u bazu). */
export function placeRow(p) {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v, max) => {
    const t = (v ?? '').toString().trim();
    return t ? t.slice(0, max) : null;
  };
  return {
    name: str(p.name, 120) || 'Bez imena',
    city: str(p.city, 80),
    address: str(p.address, 200),
    maps_url: str(p.maps_url, 500),
    lat: num(p.lat),
    lng: num(p.lng),
    tags: Array.isArray(p.tags) ? [...new Set(p.tags.map(String))] : [],
  };
}

const cleanStr = (v, max) => {
  const t = (v ?? '').toString().trim();
  return t ? t.slice(0, max) : null;
};
/** Iznos u eurima: broj s 2 decimale ili null. */
const cleanAmount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null);
/** "tko je bio": ključ osobe ('zaja') ili zajedničkog profila ('marijana+zaja'). */
const WHO_RE = /^[a-z]{1,20}(\+[a-z]{1,20})*$/;
function cleanWho(v) {
  if (typeof v === 'string' && WHO_RE.test(v)) return v;
  throw new Error('Odaberite tko je bio.');
}
/** "Ana-Marija Šimić" -> "anamarijasimic" (ključ osobe: samo mala slova) */
export function personKey(name) {
  const map = { č: 'c', ć: 'c', đ: 'd', š: 's', ž: 'z' };
  return String(name).toLowerCase().replace(/[čćđšž]/g, (c) => map[c])
    .normalize('NFD').replace(/[^a-z]/g, '').slice(0, 18) || 'osoba';
}
const groupKey = (members) => [...new Set(members)].sort().join('+');

/** Stupci za posjet. */
export function visitRow(v) {
  return {
    visit_date: v.visit_date,
    ratings: v.ratings || {},
    amount: cleanAmount(v.amount),
    who: cleanWho(v.who),
    note: cleanStr(v.note, 500),
  };
}
/** Stupci za želju. */
export function wishRow(w) {
  return {
    name: cleanStr(w.name, 120) || 'Bez imena',
    city: cleanStr(w.city, 80),
    note: cleanStr(w.note, 300),
  };
}
/** Stupci za trošak. */
export function expenseRow(e) {
  return {
    spent_on: e.spent_on,
    amount: cleanAmount(e.amount),
    note: cleanStr(e.note, 200),
    place_id: e.place_id || null,
    who: cleanWho(e.who),
  };
}

/** Prijevod grešaka na razumljiv hrvatski. */
export function friendlyError(error) {
  const msg = (error && (error.message || error.error_description || error.msg)) || String(error || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Nema interneta ili baza ne odgovara. Provjeri vezu i pokušaj ponovno.';
  }
  if (/jwt|token|not authenticated|401/i.test(msg)) {
    return 'Prijava je istekla. Upiši lozinku ponovno.';
  }
  if (/row-level security|permission denied|42501/i.test(msg)) {
    return 'Baza nije dopustila promjenu. Provjeri je li pokrenut supabase/schema.sql.';
  }
  if (/does not exist|schema cache|PGRST2|42P01/i.test(msg)) {
    return 'Tablice u bazi ne postoje ili su stare. Pokreni supabase/schema.sql u Supabaseu.';
  }
  return msg || 'Nešto je pošlo po zlu.';
}

// ---------------------------------------------------------------------
//  Supabase
// ---------------------------------------------------------------------
async function createSupabaseDb() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'kavica-auth' },
  });

  const fail = (error) => {
    if (error) {
      const e = new Error(friendlyError(error));
      e.authExpired = /jwt|token|not authenticated|401/i.test(error.message || '');
      throw e;
    }
  };

  return {
    mode: 'supabase',

    // ---- zajednička lozinka ----
    async isUnlocked() {
      const { data } = await sb.auth.getSession();
      return !!data.session;
    },
    async unlock(password) {
      const { error } = await sb.auth.signInWithPassword({ email: SHARED_EMAIL, password });
      if (error) {
        if (/invalid login|invalid credentials/i.test(error.message)) throw new Error('Kriva lozinka.');
        if (/email not confirmed/i.test(error.message)) throw new Error('Račun nije potvrđen. U Supabaseu uključi "Auto Confirm User" (vidi upute).');
        throw new Error(friendlyError(error));
      }
    },
    async lock() {
      await sb.auth.signOut();
    },

    // ---- čitanje ----
    // Supabase vraća najviše 1000 redova po upitu, pa čitamo u dijelovima
    // (inače bi se nakon 1000 posjeta stariji posjeti "izgubili" iz prikaza).
    async loadAll() {
      const PAGE = 1000;
      const readAll = async (makeQuery) => {
        const rows = [];
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await makeQuery().range(from, from + PAGE - 1);
          fail(error);
          rows.push(...(data || []));
          if (!data || data.length < PAGE) return rows;
        }
      };
      const [places, visits, wishes, expenses, people, groups] = await Promise.all([
        readAll(() => sb.from('places').select('*').order('name').order('id')),
        readAll(() => sb.from('visits').select('*')
          .order('visit_date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id')),
        readAll(() => sb.from('wishes').select('*').order('position').order('created_at').order('id')),
        readAll(() => sb.from('expenses').select('*')
          .order('spent_on', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id')),
        readAll(() => sb.from('people').select('*').order('created_at').order('key')),
        readAll(() => sb.from('groups').select('*').order('created_at').order('key')),
      ]);
      // iznosi iz baze dođu kao broj; za svaki slučaj pretvori i tekst u broj
      const num = (r) => { if (r.amount != null) r.amount = Number(r.amount); return r; };
      return { places, visits: visits.map(num), wishes, expenses: expenses.map(num), people, groups };
    },

    /**
     * Poziva cb() kad bilo tko promijeni podatke (uživo).
     * Rezerva: dok je aplikacija otvorena, svakih 30 s provjeri ima li novog,
     * za slučaj da veza uživo pukne (slab signal, mobitel štedi bateriju...).
     */
    subscribe(cb) {
      const ch = sb
        .channel('kavica-changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'places' }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'visits' }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'wishes' }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'people' }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, () => cb())
        .subscribe();
      const timer = setInterval(() => {
        if (!document.hidden) cb();
      }, 30_000);
      return () => {
        clearInterval(timer);
        sb.removeChannel(ch);
      };
    },

    // ---- kafići ----
    async createPlace(p) {
      const { data, error } = await sb
        .from('places')
        .insert({ ...placeRow(p), favorite: false })
        .select()
        .single();
      fail(error);
      return data;
    },
    async updatePlace(id, p) {
      const { error } = await sb.from('places').update(placeRow(p)).eq('id', id);
      fail(error);
    },
    async setFavorite(id, favorite) {
      const { error } = await sb.from('places').update({ favorite: !!favorite }).eq('id', id);
      fail(error);
    },
    async deletePlace(id) {
      // posjeti se brišu sami (on delete cascade), troškovi ostaju bez kafića (on delete set null)
      const { error } = await sb.from('places').delete().eq('id', id);
      fail(error);
    },

    // ---- posjeti ----
    async createVisit(v) {
      const { data, error } = await sb
        .from('visits')
        .insert({ place_id: v.place_id, ...visitRow(v) })
        .select()
        .single();
      fail(error);
      return data;
    },
    async updateVisit(id, v) {
      const { error } = await sb
        .from('visits')
        .update({ place_id: v.place_id, ...visitRow(v) })
        .eq('id', id);
      fail(error);
    },
    async deleteVisit(visit) {
      const { error } = await sb.from('visits').delete().eq('id', visit.id);
      fail(error);
    },

    // ---- lista želja ----
    async createWish(w) {
      // nova želja ide na dno liste
      const { data: last, error: e1 } = await sb.from('wishes').select('position')
        .order('position', { ascending: false }).range(0, 0);
      fail(e1);
      const position = (last?.[0]?.position || 0) + 1;
      const { data, error } = await sb.from('wishes').insert({ ...wishRow(w), position }).select().single();
      fail(error);
      return data;
    },
    async updateWish(id, w) {
      const { error } = await sb.from('wishes').update(wishRow(w)).eq('id', id);
      fail(error);
    },
    async deleteWish(id) {
      const { error } = await sb.from('wishes').delete().eq('id', id);
      fail(error);
    },
    /** ids = novi redoslijed (prvi = 1.) */
    async reorderWishes(ids) {
      const results = await Promise.all(ids.map((id, i) =>
        sb.from('wishes').update({ position: i + 1 }).eq('id', id)));
      for (const r of results) fail(r.error);
    },

    // ---- osobe ----
    async createPerson({ name, color }) {
      const clean = String(name || '').trim().slice(0, 40);
      if (!clean) throw new Error('Upišite ime.');
      const base = personKey(clean);
      // ključ mora biti jedinstven: ana, anab, anac…
      for (let i = 0; i < 26; i++) {
        const key = i ? base + 'abcdefghijklmnopqrstuvwxyz'[i] : base;
        const { data, error } = await sb.from('people')
          .insert({ key, name: clean, color: Number.isInteger(color) ? color : 0 })
          .select().single();
        if (!error) return data;
        if (error.code !== '23505') fail(error); // 23505 = ključ već postoji, probaj sljedeći
      }
      throw new Error('Nije uspjelo dodati osobu. Pokušajte drugo ime.');
    },
    async updatePerson(key, { name, color }) {
      const patch = {};
      if (name) patch.name = String(name).trim().slice(0, 40);
      if (Number.isInteger(color)) patch.color = color;
      const { error } = await sb.from('people').update(patch).eq('key', key);
      fail(error);
    },
    async deletePerson(key) {
      // baza sama odbija brisanje osobe koja ima kave ili je u zajedničkom profilu
      const { error } = await sb.from('people').delete().eq('key', key);
      fail(error);
    },

    // ---- zajednički profili ----
    async createGroup({ members, name }) {
      const key = groupKey(members);
      if (!key.includes('+')) throw new Error('Odaberite barem dvije osobe.');
      const { data, error } = await sb.from('groups')
        .insert({ key, name: name ? String(name).trim().slice(0, 40) : null })
        .select().single();
      if (error?.code === '23505') throw new Error('Taj zajednički profil već postoji.');
      fail(error);
      return data;
    },
    /** ime i/ili osobe; posjeti i troškovi idu s profilom (u bazi, u jednom koraku) */
    async updateGroup(key, { name, members }) {
      const newKey = members ? groupKey(members) : key;
      if (!newKey.includes('+')) throw new Error('Odaberite barem dvije osobe.');
      const { error } = await sb.rpc('kavica_group_update', {
        old_key: key, new_key: newKey, new_name: name ? String(name).trim().slice(0, 40) : null,
      });
      fail(error);
    },
    async deleteGroup(key) {
      const { error } = await sb.from('groups').delete().eq('key', key);
      fail(error);
    },

    // ---- troškovi ----
    async createExpense(e) {
      const { data, error } = await sb.from('expenses').insert(expenseRow(e)).select().single();
      fail(error);
      return data;
    },
    async updateExpense(id, e) {
      const { error } = await sb.from('expenses').update(expenseRow(e)).eq('id', id);
      fail(error);
    },
    async deleteExpense(id) {
      const { error } = await sb.from('expenses').delete().eq('id', id);
      fail(error);
    },
  };
}
