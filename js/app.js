// =====================================================================
//  KAVICA – ekrani i logika
//  Ekrani: lozinka, kafići (početna), kafić, novi/uredi posjet,
//          uredi kafić, rang lista.
// =====================================================================
import { createDb, isDemo } from './db.js';
import { APP_NAME, CATEGORIES, DRINKS, FEATURES } from './config.js';
import { placeStats, visitOverall, fmt, tier, mean } from './score.js';
import { esc, starsDisplay, starsInput, toast, debounce, askConfirm, askText } from './ui.js';
import { mapsLink, locationSummary, locationFieldHTML, bindLocationField, locationChanged } from './location.js';
import { openCalendar, fmtLong, todayISO } from './calendar.js';
import { REGIONS, MACROS, DAL_W, DAL_H, MACRO_OF_COUNTY, ISLAND_CITIES, regionOfPoint } from './dalmacija.js';
import { countyOfPlace, countyOfCity, countyName, suggestCities, canonicalCity, norm } from './counties.js';
import { parseAmount, fmtEur, amountInputValue, moneyEntries, totals, lastMonths, byPlace, avgPerVisit } from './money.js';
import { buildMonth, monthKeys, monthSummaries, monthLabel, isMonthKey } from './memories.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const view = $('#view');
/** sve ocjene: pića pa kafić (kava je prva, kao i prije) */
const RATINGS = [...DRINKS, ...CATEGORIES];
const CAT_KEYS = RATINGS.map((c) => c.key);
const DRINK_KEYS = DRINKS.map((d) => d.key);
const FEATURE_KEYS = FEATURES.map((f) => f.key);
const featureLabel = (key) => FEATURES.find((f) => f.key === key)?.label;
/** samo značajke koje postoje u config.js, u njihovom redoslijedu */
const featuresOf = (place) => FEATURE_KEYS.filter((k) => (place.tags || []).includes(k));

// ---- osobe i ekipe ("tko je bio") ----
// who je ključ: jedna osoba 'zaja' ili ekipa 'marijana+zaja' (ključevi abecedno, spojeni s +).
// Ništa nije fiksno: sve osobe i zajednički profili dodaju se u aplikaciji.
const COLORS = 6;
const personBy = (k) => state.people.find((p) => p.key === k);
const personIndex = (k) => { const i = state.people.findIndex((p) => p.key === k); return i < 0 ? 999 : i; };
function normWho(w) {
  const s = typeof w === 'string' ? w : '';
  return [...new Set(s.split(/[+\s]+/).filter(Boolean))].sort().join('+');
}
const whoOf = (row) => normWho(row?.who);
/** članovi ekipe, poredani kao osobe u aplikaciji (Žaja prvi) */
const membersOf = (key) => normWho(key).split('+').sort((a, b) => personIndex(a) - personIndex(b));
const isGroup = (key) => normWho(key).includes('+');
const keyOf = (members) => normWho([...members].join('+'));
const personName = (k) => personBy(k)?.name || 'Netko';
const joinNames = (n) => (n.length <= 1 ? n[0] || '' : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`);
const groupBy = (k) => state.groups.find((g) => g.key === normWho(k));
/** "Žaja", "Žaja & Marijana", "Žaja, Marijana & Marija" ili ime koje ste dali ekipi */
const whoName = (key) => (isGroup(key) && groupBy(key)?.name) || joinNames(membersOf(key).map(personName));
const whoShort = whoName;
/** zadano kod novog posjeta: prvi zajednički profil (vaš par), inače prva osoba */
/** zadano kod novog posjeta: zadnji odabir na ovom mobitelu, inače prvi zajednički profil ili prva osoba */
const LAST_WHO_KEY = 'kavica-zadnji-tko';
function rememberWho(key) { try { localStorage.setItem(LAST_WHO_KEY, key); } catch { /* ništa */ } }
function defaultWho() {
  let last = '';
  try { last = localStorage.getItem(LAST_WHO_KEY) || ''; } catch { /* ništa */ }
  if (last && validWho(normWho(last))) return normWho(last);
  return state.groups[0]?.key || state.people[0]?.key || '';
}
/** postoji li profil: osoba, ili zajednički profil koji ste napravili (ili koji ima posjete) */
const hasEntries = (key) => state.visits.some((v) => whoOf(v) === key) || state.expenses.some((e) => whoOf(e) === key);
const validWho = (key) => !!key && membersOf(key).every((k) => personBy(k)) && (!isGroup(key) || !!groupBy(key) || hasEntries(key));
const toneOf = (key) => (isGroup(key) ? 'pc-group' : `pc-c${(personBy(key)?.color ?? 0) % COLORS}`);
const PDF_TONES = [[67, 49, 15], [63, 77, 20], [122, 92, 34], [122, 59, 34], [47, 74, 62], [74, 47, 58]];
const pdfTone = (key) => (isGroup(key) ? [159, 140, 77] : PDF_TONES[(personBy(key)?.color ?? 0) % COLORS]);

/** Zajednički profili koje ste sami napravili (redom kako su dodani). */
function knownGroups() {
  return state.groups.map((g) => g.key).filter((k) => isGroup(k) && membersOf(k).every((m) => personBy(m)));
}
/** svi profili: osobe pa ekipe */
const allProfiles = () => [...state.people.map((p) => p.key), ...knownGroups()];

/** Slika profila: fotka ili početno slovo; za ekipu do 3 kružića. */
function avatar(key, cls = '') {
  const m = membersOf(key);
  if (m.length > 1) {
    const shown = m.slice(0, 3).map((k) => avatar(k, 'mini')).join('');
    const more = m.length > 3 ? `<span class="avatar mini av-more">+${m.length - 3}</span>` : '';
    return `<span class="avatar-pair ${cls}">${shown}${more}</span>`;
  }
  const p = personBy(m[0]);
  if (p?.photo) return `<span class="avatar ${cls} has-photo"><img src="${esc(p.photo)}" alt=""></span>`;
  return `<span class="avatar ${cls} av-c${(p?.color ?? 0) % COLORS}" aria-hidden="true">${esc((p?.name || '?').charAt(0))}</span>`;
}

/** Prva slobodna boja (da se osobe razlikuju). */
function nextColor() {
  const used = new Set(state.people.map((p) => p.color));
  for (let c = 0; c < COLORS; c++) if (!used.has(c)) return c;
  return state.people.length % COLORS;
}

/**
 * Dijalog za osobu: ime + boja (+ brisanje kod uređivanja).
 * Vraća { name, color }, { delete: true } ili null.
 */
function personDialog(person = null, { canDelete = false, whyNot = '' } = {}) {
  return new Promise((resolve) => {
    document.querySelector('.dialog-backdrop')?.remove();
    let color = person ? person.color % COLORS : nextColor();
    const wrap = document.createElement('div');
    wrap.className = 'dialog-backdrop';
    wrap.innerHTML = `
      <form class="dialog ask-text person-dialog" role="dialog" aria-modal="true" aria-labelledby="pd-title" novalidate>
        <p id="pd-title" class="dlg-title">${person ? 'Uredi osobu' : 'Nova osoba'}</p>
        <div class="pd-row">
          <span class="avatar lg av-c${color}" id="pd-avatar" aria-hidden="true">${esc((person?.name || '?').charAt(0))}</span>
          <input id="pd-name" maxlength="40" autocomplete="off" autocapitalize="words" placeholder="Ime, npr. Marija" value="${esc(person?.name || '')}">
        </div>
        <span class="pd-label">Boja</span>
        <div class="pd-colors" role="radiogroup" aria-label="Boja">
          ${Array.from({ length: COLORS }, (_, c) => `<button type="button" class="pd-color av-c${c} ${c === color ? 'on' : ''}" data-color="${c}" role="radio" aria-checked="${c === color}" aria-label="Boja ${c + 1}"></button>`).join('')}
        </div>
        ${person ? '' : '<p class="muted small">Osoba se pojavi u izboru "Tko je bio" i dobije svoj profil.</p>'}
        <p class="form-error" id="pd-error" role="alert"></p>
        <div class="dialog-actions">
          <button type="button" class="btn ghost" data-v="0">Odustani</button>
          <button type="submit" class="btn primary">${person ? 'Spremi' : 'Dodaj'}</button>
        </div>
        ${person ? (canDelete
          ? '<button type="button" class="btn link-btn block danger" data-delete>Obriši osobu</button>'
          : `<p class="muted small center">${esc(whyNot)}</p>`) : ''}
      </form>`;
    const input = wrap.querySelector('#pd-name');
    const av = wrap.querySelector('#pd-avatar');
    const done = (v) => { wrap.remove(); resolve(v); };
    input.addEventListener('input', () => { av.textContent = (input.value.trim() || '?').charAt(0); });
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('button[data-v="0"]')) return done(null);
      if (e.target.closest('[data-delete]')) return done({ delete: true });
      const c = e.target.closest('[data-color]');
      if (c) {
        color = Number(c.dataset.color);
        av.className = `avatar lg av-c${color}`;
        wrap.querySelectorAll('[data-color]').forEach((b) => {
          const on = Number(b.dataset.color) === color;
          b.classList.toggle('on', on);
          b.setAttribute('aria-checked', String(on));
        });
      }
    });
    wrap.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim().replace(/\s+/g, ' ');
      const err = wrap.querySelector('#pd-error');
      if (!name) { err.textContent = 'Upišite ime.'; input.focus(); return; }
      const twin = state.people.find((p) => p.name.toLowerCase() === name.toLowerCase() && p.key !== person?.key);
      if (twin) { err.textContent = `${twin.name} već postoji.`; return; }
      done({ name, color });
    });
    document.body.appendChild(wrap);
    if (!person) input.focus();
  });
}

/** Nova osoba (dijalog). Vraća osobu ili null. */
async function addPersonDialog() {
  const res = await personDialog();
  if (!res) return null;
  try {
    const p = await state.db.createPerson(res);
    await refresh();
    toast(`Dodano: ${p.name}`);
    return personBy(p.key) || p;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

/**
 * Zajednički profil: novi ili uređivanje (članovi, ime, brisanje).
 * Vraća ključ profila, '' ako je obrisan, ili null ako je odustao.
 */
function groupDialog(editKey = null) {
  return new Promise((resolve) => {
    document.querySelector('.dialog-backdrop')?.remove();
    const editing = editKey ? groupBy(editKey) : null;
    const sel = new Set(editing ? membersOf(editKey) : []);
    const used = editing ? hasEntries(editKey) : false;
    const wrap = document.createElement('div');
    wrap.className = 'dialog-backdrop';
    wrap.innerHTML = `
      <form class="dialog ask-text group-dialog" role="dialog" aria-modal="true" aria-labelledby="gd-title" novalidate>
        <p id="gd-title" class="dlg-title">${editing ? 'Uredi zajednički profil' : 'Novi zajednički profil'}</p>
        <p class="muted small">${editing ? 'Dodajte ili maknite osobe. Posjeti i troškovi ostaju uz ovaj profil.' : 'Tko zajedno prati statistiku? Odaberite barem dvije osobe.'}</p>
        <div class="people-picker" id="gd-people">
          ${state.people.map((p) => `<button type="button" class="pp-chip" data-person="${esc(p.key)}" aria-pressed="false">${avatar(p.key, 'xs')}<span>${esc(p.name)}</span></button>`).join('')}
          <button type="button" class="pp-chip pp-add" data-gd-add-person>${PLUS}<span>Osoba</span></button>
        </div>
        <label for="gd-name">Ime <span class="opt">neobavezno</span></label>
        <input id="gd-name" maxlength="40" autocomplete="off" autocapitalize="sentences" placeholder="Npr. Ekipa s faksa" value="${esc(editing?.name || '')}">
        <p class="form-error" id="gd-error" role="alert"></p>
        <div class="dialog-actions">
          <button type="button" class="btn ghost" data-v="0">Odustani</button>
          <button type="submit" class="btn primary">${editing ? 'Spremi' : 'Napravi'}</button>
        </div>
        ${editing ? (used
          ? '<p class="muted small center">Profil s posjetima ili troškovima ne može se obrisati, ali mu možete promijeniti osobe i ime.</p>'
          : '<button type="button" class="btn link-btn block danger" data-gd-delete>Obriši zajednički profil</button>') : ''}
      </form>`;
    const done = (v) => { wrap.remove(); resolve(v); };
    const paint = () => {
      wrap.querySelectorAll('[data-person]').forEach((b) => {
        const on = sel.has(b.dataset.person);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      wrap.querySelector('#gd-name').placeholder = sel.size >= 2 ? joinNames(membersOf(keyOf(sel)).map(personName)) : 'Npr. Ekipa s faksa';
    };
    wrap.addEventListener('click', async (e) => {
      if (e.target === wrap || e.target.closest('button[data-v="0"]')) return done(null);
      if (e.target.closest('[data-gd-delete]')) {
        wrap.remove();
        if (!(await askConfirm(`Obrisati zajednički profil ${whoName(editKey)}?`, { ok: 'Obriši', danger: true }))) return resolve(null);
        try {
          await state.db.deleteGroup(editKey);
          await refresh();
          toast('Obrisano');
          resolve('');
        } catch (ex) { toast(ex.message, 'error'); resolve(null); }
        return;
      }
      if (e.target.closest('[data-gd-add-person]')) {
        // nova osoba usred izrade profila: privremeno makni ovaj dijalog
        wrap.remove();
        const p = await addPersonDialog();
        if (p) sel.add(p.key);
        const picker = wrap.querySelector('#gd-people');
        if (p && !picker.querySelector(`[data-person="${CSS.escape(p.key)}"]`)) {
          picker.querySelector('[data-gd-add-person]').insertAdjacentHTML('beforebegin', `<button type="button" class="pp-chip" data-person="${esc(p.key)}" aria-pressed="true">${avatar(p.key, 'xs')}<span>${esc(p.name)}</span></button>`);
        }
        document.body.appendChild(wrap);
        paint();
        return;
      }
      const b = e.target.closest('[data-person]');
      if (b) { const k = b.dataset.person; if (sel.has(k)) sel.delete(k); else sel.add(k); paint(); }
    });
    wrap.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = wrap.querySelector('#gd-error');
      if (sel.size < 2) { err.textContent = 'Odaberite barem dvije osobe.'; return; }
      const key = keyOf(sel);
      if (key !== editKey && groupBy(key)) { err.textContent = `${whoName(key)} već imaju zajednički profil.`; return; }
      const name = wrap.querySelector('#gd-name').value.trim() || null;
      try {
        if (editing) await state.db.updateGroup(editKey, { members: [...sel], name });
        else await state.db.createGroup({ members: [...sel], name });
        await refresh();
        toast(editing ? 'Spremljeno' : `Napravljeno: ${whoName(key)}`);
        done(key);
      } catch (ex) {
        err.textContent = ex.message;
      }
    });
    document.body.appendChild(wrap);
    paint();
  });
}
const addGroupDialog = () => groupDialog();

/** Izbor "Tko je bio": jedna osoba ili jedan zajednički profil. */
function whoOption(key, on) {
  return `<button type="button" class="pp-chip ${isGroup(key) ? 'pp-group' : ''} ${on ? 'on' : ''}" data-who="${esc(key)}" role="radio" aria-checked="${on}">${avatar(key, 'xs')}<span>${esc(whoName(key))}</span></button>`;
}
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function whoPicker(selected, id) {
  const sel = normWho(selected);
  return `<div class="who-pick" id="${id}" role="radiogroup" aria-label="Tko je bio">
    <div class="people-picker" data-row="people">
      ${state.people.map((p) => whoOption(p.key, sel === p.key)).join('')}
      <button type="button" class="pp-chip pp-add" data-add-person>${PLUS}<span>Osoba</span></button>
    </div>
    <span class="pp-row-label">Zajedno</span>
    <div class="people-picker" data-row="groups">
      ${knownGroups().map((k) => whoOption(k, sel === k)).join('')}
      <button type="button" class="pp-chip pp-add" data-add-group>${PLUS}<span>Zajednički profil</span></button>
    </div>
  </div>`;
}
/** Vraća funkciju koja daje odabrani ključ ('zaja', 'marijana+zaja'…) ili null. */
function bindWhoPicker(root, id, initial) {
  let value = validWho(normWho(initial)) ? normWho(initial) : null;
  const box = root.querySelector('#' + id);
  const paint = () => box.querySelectorAll('[data-who]').forEach((b) => {
    const on = b.dataset.who === value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-add-person]')) {
      const p = await addPersonDialog();
      if (!p) return;
      if (!box.querySelector(`[data-who="${CSS.escape(p.key)}"]`)) box.querySelector('[data-add-person]').insertAdjacentHTML('beforebegin', whoOption(p.key, false));
      value = p.key; paint();
      return;
    }
    if (e.target.closest('[data-add-group]')) {
      const k = await addGroupDialog();
      if (!k) return;
      if (!box.querySelector(`[data-who="${CSS.escape(k)}"]`)) box.querySelector('[data-add-group]').insertAdjacentHTML('beforebegin', whoOption(k, false));
      value = k; paint();
      return;
    }
    const b = e.target.closest('[data-who]');
    if (!b) return;
    value = b.dataset.who;
    paint();
  });
  paint();
  return () => value;
}

const state = {
  db: null,
  people: [],    // osobe (Žaja, Marijana, …); redoslijed = kako se prikazuju
  groups: [],    // zajednički profili koje ste napravili: { key: 'marijana+zaja', name }
  places: [],
  visits: [],
  wishes: [],    // lista želja (redoslijed = position)
  expenses: [],  // zasebni troškovi
  stats: new Map(), // place_id -> placeStats
  unsubscribe: null,
};

// ---------------------------------------------------------------------
//  Podaci
// ---------------------------------------------------------------------
async function refresh() {
  const data = await state.db.loadAll();
  state.places = data.places;
  state.visits = data.visits;
  state.wishes = data.wishes || [];
  state.expenses = data.expenses || [];
  state.people = data.people || [];
  state.groups = (data.groups || []).map((g) => ({ ...g, key: [...new Set(g.key.split('+'))].sort().join('+') }));
  state.placeMap = new Map(state.places.map((p) => [p.id, p]));

  const byPlace = new Map();
  for (const v of state.visits) {
    if (!byPlace.has(v.place_id)) byPlace.set(v.place_id, []);
    byPlace.get(v.place_id).push(v);
  }
  state.stats = new Map();
  for (const p of state.places) {
    state.stats.set(p.id, placeStats(byPlace.get(p.id) || [], CAT_KEYS));
  }
}

const statsOf = (id) => state.stats.get(id) || placeStats([], CAT_KEYS);
const placeById = (id) => state.placeMap?.get(id) || state.places.find((p) => p.id === id);
const overallOf = (visit) => visitOverall(visit, CAT_KEYS);

/** Svi do sad upisani gradovi (za prijedloge). */
function knownCities() {
  const set = new Map();
  for (const p of state.places) {
    const c = (p.city || '').trim();
    if (c && !set.has(c.toLowerCase())) set.set(c.toLowerCase(), c);
  }
  return [...set.values()].sort((a, b) => a.localeCompare(b, 'hr'));
}

/** "danas", "jučer", "prije 5 dana", inače kratki datum */
function relDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const then = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - then) / 86400000);
  if (days === 0) return 'danas';
  if (days === 1) return 'jučer';
  if (days > 1 && days < 7) return `prije ${days} dana`;
  return `${d}. ${m}. ${y}.`;
}

function visitsWord(n) {
  if (n % 10 === 1 && n % 100 !== 11) return `${n} posjet`;
  return `${n} posjeta`;
}
function placesWord(n) {
  if (n % 10 === 1 && n % 100 !== 11) return `${n} kafić`;
  return `${n} kafića`;
}

// ---------------------------------------------------------------------
//  Favoriti (srce)
// ---------------------------------------------------------------------
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.6-4.7-7.6-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.6 2.5c0 5.7-7.6 10.4-7.6 10.4z"/></svg>';

function favButton(p, extraClass = '') {
  const on = !!p.favorite;
  return `<button type="button" class="fav ${extraClass} ${on ? 'on' : ''}" data-fav="${esc(p.id)}"
    aria-pressed="${on}" aria-label="${on ? 'Makni iz favorita' : 'Dodaj u favorite'}">${HEART}</button>`;
}

function paintFav(id, on) {
  $$(`.fav[data-fav="${CSS.escape(id)}"]`).forEach((b) => {
    b.classList.toggle('on', on);
    b.classList.remove('pop');
    if (on) { void b.offsetWidth; b.classList.add('pop'); }
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Makni iz favorita' : 'Dodaj u favorite');
  });
}

async function toggleFavorite(id) {
  const p = placeById(id);
  if (!p) return;
  const next = !p.favorite;
  p.favorite = next;
  paintFav(id, next);
  if (navigator.vibrate) { try { navigator.vibrate(10); } catch { /* ništa */ } }
  if (!next && homeState.tab === 'fav' && renderHomeList) renderHomeList();
  try {
    await state.db.setFavorite(id, next);
  } catch (err) {
    p.favorite = !next;
    paintFav(id, !next);
    if (renderHomeList) renderHomeList();
    toast(err.message, 'error');
  }
}

// ---------------------------------------------------------------------
//  Prekidači "Što kafić ima" (ima / nema)
// ---------------------------------------------------------------------
function featureSwitches(selected = []) {
  return `<div class="switch-list">
    ${FEATURES.map((f) => {
      const on = selected.includes(f.key);
      return `<button type="button" class="switch-row" role="switch" aria-checked="${on}" data-feature="${esc(f.key)}">
        <span class="sw-text"><b>${esc(f.label)}</b><small>${esc(f.hint || '')}</small></span>
        <span class="sw" aria-hidden="true"><i></i></span>
      </button>`;
    }).join('')}
  </div>`;
}
function bindSwitches(root) {
  $$('.switch-row', root).forEach((row) =>
    row.addEventListener('click', () => {
      const on = row.getAttribute('aria-checked') !== 'true';
      row.setAttribute('aria-checked', String(on));
    })
  );
}
function setSwitches(root, selected) {
  $$('.switch-row', root).forEach((row) =>
    row.setAttribute('aria-checked', String(selected.includes(row.dataset.feature)))
  );
}
const readSwitches = (root) =>
  $$('.switch-row[aria-checked="true"]', root).map((r) => r.dataset.feature);

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** Svi podaci kafića za spremanje (ostali tagovi koje config ne zna se čuvaju). */
function placePatch(place, changes) {
  const base = {
    name: place.name,
    city: place.city || null,
    address: place.address || null,
    maps_url: place.maps_url || null,
    lat: place.lat ?? null,
    lng: place.lng ?? null,
    tags: place.tags || [],
  };
  const next = { ...base, ...changes };
  if (changes.features) {
    const keepOther = (place.tags || []).filter((t) => !FEATURE_KEYS.includes(t));
    next.tags = [...keepOther, ...changes.features];
    delete next.features;
  }
  return next;
}

// ---------------------------------------------------------------------
//  Usmjeravanje (hash)
// ---------------------------------------------------------------------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(query) };
}

/** Gumb + u donjoj traci (kad si na kafiću, novi posjet ide tom kafiću). */
function setAddTarget(href) {
  $('#nav-add').href = href;
}

function setMode({ nav, form = false }) {
  $$('#nav a[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === nav));
  document.body.classList.toggle('form-mode', form);
}

let renderHomeList = null;

function closeOverlays() {
  $$('.dialog-backdrop').forEach((d) => d.remove());
}

async function route({ keepScroll = false } = {}) {
  const { parts, params } = parseHash();
  const [a, b] = parts;
  if (!keepScroll) { window.scrollTo(0, 0); closeOverlays(); }
  setAddTarget('#/add');
  renderHomeList = null;

  try {
    if (!a) { setMode({ nav: 'home' }); return viewHome(); }
    if (a === 'place' && b) { setMode({ nav: 'home' }); return viewPlace(b); }
    if (a === 'add') { setMode({ nav: '', form: true }); return viewVisitForm({ placeId: params.get('place'), wishId: params.get('wish') }); }
    if (a === 'visit' && b) { setMode({ nav: '', form: true }); return viewVisitForm({ visitId: b }); }
    if (a === 'place-edit' && b) { setMode({ nav: '', form: true }); return viewPlaceEdit(b); }
    if (a === 'ranking') { setMode({ nav: 'ranking' }); return viewRanking(); }
    if (a === 'wishes') { homeState.tab = 'wishes'; setMode({ nav: 'home' }); return viewHome(); }
    if (a === 'map') { setMode({ nav: 'map' }); return viewMap(); }
    if (a === 'wish-add') { setMode({ nav: '', form: true }); return viewWishForm({}); }
    if (a === 'wish' && b) { setMode({ nav: '', form: true }); return viewWishForm({ wishId: b }); }
    if (a === 'profile' && !b) { setMode({ nav: 'profile' }); return viewProfiles(); }
    if (a === 'profile' && b) { setMode({ nav: 'profile' }); return viewProfile(b); }
    if (a === 'memory' && b) { setMode({ nav: 'profile' }); return viewMemory(b); }
    if (a === 'wallet') { location.hash = '#/profile'; return; }
    if (a === 'expense-add') { setMode({ nav: '', form: true }); return viewExpenseForm({ placeId: params.get('place'), who: params.get('who') }); }
    if (a === 'expense' && b) { setMode({ nav: '', form: true }); return viewExpenseForm({ expenseId: b }); }
    location.hash = '#/';
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty"><p>Nešto je pošlo po zlu.</p><p class="muted">${esc(err.message)}</p></div>`;
  }
}

function isEditing() {
  return /^#\/(add|visit|place-edit|wish-add|wish\/|expense)/.test(location.hash);
}

// ---------------------------------------------------------------------
//  Lozinka
// ---------------------------------------------------------------------
function showLock(message = '') {
  document.body.classList.add('locked');
  view.innerHTML = `
    <section class="lock">
      <img class="lock-logo" src="icons/cat-cream.png" alt="${esc(APP_NAME)}" width="132" height="119">
      <form id="lock-form" class="lock-form" novalidate>
        <label for="lock-pass">Lozinka</label>
        <input type="password" id="lock-pass" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required>
        <p class="form-error" id="lock-error" role="alert">${esc(message)}</p>
        <button class="btn cream block" type="submit">Uđi</button>
        ${isDemo ? `<p class="lock-hint">Pregled: lozinka je kavica</p>` : ''}
      </form>
    </section>`;

  $('#lock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    btn.textContent = 'Ulazim…';
    try {
      // mala/velika slova nisu bitna (mobitel često sam stavi veliko slovo)
      await state.db.unlock($('#lock-pass').value.trim().toLowerCase());
      await start();
    } catch (err) {
      $('#lock-error').textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Uđi';
    }
  });
}

// ---------------------------------------------------------------------
//  Ekran: kafići
// ---------------------------------------------------------------------
const MIN_SCORES = [
  { v: null, label: 'Sve' },
  { v: 3, label: '3+' },
  { v: 4, label: '4+' },
  { v: 4.5, label: '4,5+' },
];
const homeState = { q: '', tab: 'recent', minScore: null, feats: [], who: null, showAll: {}, wishArea: null, wishCity: null };
const LIST_SIZE = 10;

function showAllButton(total) {
  if (total <= LIST_SIZE) return '';
  const open = !!homeState.showAll[homeState.tab];
  return `<button type="button" class="btn ghost block show-all" data-showall aria-expanded="${open}">${open ? 'Prikaži manje' : `Prikaži sve (${total})`}</button>`;
}
const cap = (list) => (homeState.showAll[homeState.tab] ? list : list.slice(0, LIST_SIZE));

const filterCount = (f = homeState) => (f.minScore != null ? 1 : 0) + (f.who ? 1 : 0) + f.feats.length;

/** Kafići koji prolaze tražilicu, karticu (Nedavno/Favoriti) i filter. */
function filterPlaces(f = homeState) {
  const q = f.q.trim().toLowerCase();
  const items = state.places.filter((p) => {
    if (f.tab === 'fav' && !p.favorite) return false;
    if (f.minScore != null) {
      const o = statsOf(p.id).overall;
      if (o == null || o < f.minScore - 1e-9) return false;
    }
    const has = p.tags || [];
    if (!f.feats.every((k) => has.includes(k))) return false;
    if (f.who && !state.visits.some((v) => v.place_id === p.id && membersOf(whoOf(v)).includes(f.who))) return false;
    if (!q) return true;
    return `${p.name} ${p.city || ''}`.toLowerCase().includes(q);
  });
  // Nedavno: zadnji posjet prvi (kafići bez posjeta po datumu dodavanja)
  const key = (p) => statsOf(p.id).lastVisit || (p.created_at || '').slice(0, 10);
  items.sort((a, b) => key(b).localeCompare(key(a)) || a.name.localeCompare(b.name, 'hr'));
  return items;
}

function viewHome() {
  if (!state.places.length && !state.wishes.length) {
    view.innerHTML = `
      <div class="empty">
        <img src="icons/cat-brown.png" alt="" width="84" height="76">
        <h2>Još nema kafića</h2>
        <p class="muted">Kad sljedeći put popijete kavu negdje, dodajte prvi posjet.</p>
        <a class="btn primary" href="#/add">Dodaj prvi posjet</a>
        <a class="btn ghost" href="#/wish-add">Dodaj kafić na listu želja</a>
      </div>`;
    return;
  }
  // nema kafića, ali ima želja: odmah pokaži želje
  if (!state.places.length && homeState.tab !== 'wishes') homeState.tab = 'wishes';

  const lastVisit = state.visits[0];
  const lastPlace = lastVisit ? placeById(lastVisit.place_id) : null;

  view.innerHTML = `
    <div class="home-top">
      <div class="search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="q" type="search" placeholder="Traži kafić ili grad" value="${esc(homeState.q)}" autocomplete="off" enterkeyhint="search" aria-label="Traži">
      </div>
      <div class="home-controls">
        <div class="seg" id="tabs">
          <button data-tab="recent" class="${homeState.tab === 'recent' ? 'on' : ''}">Nedavno</button>
          <button data-tab="fav" class="tab-fav ${homeState.tab === 'fav' ? 'on' : ''}">${HEART}Favoriti</button>
          <button data-tab="wishes" class="tab-wish ${homeState.tab === 'wishes' ? 'on' : ''}">${ICON_BOOKMARK}Želje</button>
        </div>
        <button type="button" class="filter-btn" id="open-filter" aria-haspopup="dialog" aria-label="Filter">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
          <span class="filter-count" id="filter-count"></span>
        </button>
      </div>
      <div class="active-filters" id="active-filters"></div>
    </div>

    <div id="last-visit-slot">
    ${lastPlace ? `
      <a class="last-visit" href="#/place/${esc(lastPlace.id)}">
        <span class="lv-label">Zadnji posjet · ${esc(relDate(lastVisit.visit_date))}</span>
        <span class="lv-name">${esc(lastPlace.name)}</span>
        <span class="lv-score">${starsDisplay(overallOf(lastVisit), 'sm light')} ${fmt(overallOf(lastVisit))}</span>
      </a>` : ''}
    </div>

    <p class="list-meta" id="list-meta"></p>
    <div id="list" class="list"></div>`;

  const renderList = () => {
    const items = filterPlaces();
    const n = filterCount();
    const filtered = n > 0 || !!homeState.q.trim() || homeState.tab === 'fav';

    // zadnji posjet samo na čistom "Nedavno"
    $('#last-visit-slot').hidden = filtered;

    // gumb Filter + aktivni filteri kao oznake koje se mogu maknuti
    $('#filter-count').textContent = n ? String(n) : '';
    $('#open-filter').classList.toggle('active', n > 0);
    const pills = [];
    if (homeState.minScore != null) {
      pills.push(`<button type="button" class="pill" data-clear="score">Ocjena ${esc(MIN_SCORES.find((s) => s.v === homeState.minScore).label)}<span aria-hidden="true">×</span></button>`);
    }
    if (homeState.who) {
      pills.push(`<button type="button" class="pill" data-clear="who">${esc(personName(homeState.who))}<span aria-hidden="true">×</span></button>`);
    }
    for (const k of homeState.feats) {
      pills.push(`<button type="button" class="pill" data-clear="${esc(k)}">${esc(featureLabel(k))}<span aria-hidden="true">×</span></button>`);
    }
    $('#active-filters').innerHTML = pills.join('');
    $('#active-filters').hidden = !pills.length;

    const wishMode = homeState.tab === 'wishes';
    if (wishMode) {
      $('#last-visit-slot').hidden = true;
      const q = homeState.q.trim().toLowerCase();
      const wf = { area: homeState.wishArea, city: homeState.wishCity };
      const nf = (wf.area ? 1 : 0) + (wf.city ? 1 : 0);
      $('#filter-count').textContent = nf ? String(nf) : '';
      $('#open-filter').classList.toggle('active', nf > 0);
      const wpills = [];
      if (wf.area) wpills.push(`<button type="button" class="pill" data-clear="wish-area">${esc(wishAreaName(wf.area))}<span aria-hidden="true">×</span></button>`);
      if (wf.city) wpills.push(`<button type="button" class="pill" data-clear="wish-city">${esc(wf.city)}<span aria-hidden="true">×</span></button>`);
      $('#active-filters').innerHTML = wpills.join('');
      $('#active-filters').hidden = !wpills.length;
      const wishes = filterWishes(wf).filter((w) => !q || `${w.name} ${w.city || ''}`.toLowerCase().includes(q));
      const locked = !!q || nf > 0;   // kod filtera se redoslijed ne mijenja (ne vide se sve želje)
      $('#list-meta').textContent = wishes.length
        ? `${wishes.length === 1 ? '1 želja' : `${wishes.length} želja`}${locked ? '' : ' · strelicama mijenjate redoslijed'}`
        : (nf ? 'Nijedna želja ne odgovara filteru.' : '');
      $('#list').innerHTML = wishesHTML(cap(wishes), locked) + showAllButton(wishes.length);
      return;
    }
    $('#list-meta').textContent = placesWord(items.length);
    let empty = 'Nijedan kafić ne odgovara. Probajte maknuti neki filter.';
    if (!state.places.length) empty = 'Još nema posjeta. Dodirnite + da dodate prvi.';
    if (homeState.tab === 'fav' && !state.places.some((p) => p.favorite)) {
      empty = 'Još nemate favorita. Dodirnite srce na kafiću da ga dodate.';
    }
    $('#list').innerHTML = items.length
      ? cap(items).map(placeCard).join('') + showAllButton(items.length)
      : `<p class="muted center pad">${empty}</p>`;
  };
  renderHomeList = renderList;
  renderList();

  $('#q').addEventListener('input', debounce((e) => { homeState.q = e.target.value; renderList(); }));
  $('#list').addEventListener('click', async (e) => {
    if (e.target.closest('[data-showall]')) {
      homeState.showAll[homeState.tab] = !homeState.showAll[homeState.tab];
      renderList();
      return;
    }
    const btn = e.target.closest('[data-move]');
    if (!btn || btn.disabled) return;
    await moveWish(btn.closest('.wish').dataset.id, Number(btn.dataset.move), renderList);
  });
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    homeState.tab = b.dataset.tab;
    $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    renderList();
  });
  $('#open-filter').addEventListener('click', () => (homeState.tab === 'wishes' ? openWishFilter(renderList) : openFilter(renderList)));
  $('#active-filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-clear]');
    if (!b) return;
    if (b.dataset.clear === 'wish-area') homeState.wishArea = null;
    else if (b.dataset.clear === 'wish-city') homeState.wishCity = null;
    else if (b.dataset.clear === 'score') homeState.minScore = null;
    else if (b.dataset.clear === 'who') homeState.who = null;
    else homeState.feats = homeState.feats.filter((k) => k !== b.dataset.clear);
    renderList();
  });
}

// ---- filter za Želje: dio Dalmacije i grad ----
const wishAreaOf = (w) => regionOfPlace({ city: w.city }) || 'nepoznato';
function wishAreaName(id) {
  if (id === 'izvan') return 'Izvan Dalmacije';
  if (id === 'nepoznato') return 'Bez grada';
  return regionBy(id)?.name || id;
}
function filterWishes(f) {
  return state.wishes.filter((w) => (!f.area || wishAreaOf(w) === f.area) && (!f.city || (w.city || '') === f.city));
}

/** Ladica s filterom za želje. */
function openWishFilter(onApply) {
  const draft = { area: homeState.wishArea, city: homeState.wishCity };
  const order = [...REGIONS.map((r) => r.id), 'izvan', 'nepoznato'];
  const areas = order.filter((id) => state.wishes.some((w) => wishAreaOf(w) === id));
  const wrap = document.createElement('div');
  wrap.className = 'dialog-backdrop';
  const paintCities = () => {
    const cities = [...new Set(state.wishes.filter((w) => !draft.area || wishAreaOf(w) === draft.area).map((w) => w.city).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'hr'));
    if (draft.city && !cities.includes(draft.city)) draft.city = null;
    return cities.length ? `
      <button type="button" data-city="" class="chip ${!draft.city ? 'on' : ''}">Svi</button>
      ${cities.map((c) => `<button type="button" data-city="${esc(c)}" class="chip ${draft.city === c ? 'on' : ''}">${esc(c)}</button>`).join('')}`
      : '<p class="muted small">Želje nemaju upisan grad.</p>';
  };
  wrap.innerHTML = `
    <div class="dialog sheet filter-sheet" role="dialog" aria-modal="true" aria-label="Filter želja">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <h2>Filter želja</h2>
        <button type="button" class="link" data-act="clear">Očisti</button>
      </div>
      <h3 class="sheet-label">Dio Dalmacije</h3>
      <div class="chip-wrap" id="wf-area">
        <button type="button" data-area="" class="chip ${!draft.area ? 'on' : ''}">Svugdje</button>
        ${areas.map((id) => `<button type="button" data-area="${esc(id)}" class="chip ${draft.area === id ? 'on' : ''}">${esc(wishAreaName(id))}</button>`).join('')}
      </div>
      <h3 class="sheet-label">Grad</h3>
      <div class="chip-wrap" id="wf-city">${paintCities()}</div>
      <button type="button" class="btn primary block" data-act="apply" id="wf-apply"></button>
    </div>`;
  const sync = () => {
    $$('#wf-area button', wrap).forEach((b) => b.classList.toggle('on', (b.dataset.area || null) === draft.area));
    $('#wf-city', wrap).innerHTML = paintCities();
    const n = filterWishes(draft).length;
    $('#wf-apply', wrap).textContent = n ? `Prikaži ${n === 1 ? '1 želju' : n < 5 ? `${n} želje` : `${n} želja`}` : 'Nema takvih želja';
  };
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) return wrap.remove();
    const a = e.target.closest('#wf-area button');
    if (a) { draft.area = a.dataset.area || null; return sync(); }
    const c = e.target.closest('#wf-city button');
    if (c) { draft.city = c.dataset.city || null; return sync(); }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'clear') { draft.area = null; draft.city = null; return sync(); }
    if (act === 'apply') {
      homeState.wishArea = draft.area;
      homeState.wishCity = draft.city;
      homeState.showAll.wishes = false;
      wrap.remove();
      onApply();
    }
  });
  document.body.appendChild(wrap);
  sync();
}

/** Ladica s filterom: minimalna ocjena + što kafić ima. */
function openFilter(onApply) {
  const draft = { ...homeState, feats: [...homeState.feats] };

  const wrap = document.createElement('div');
  wrap.className = 'dialog-backdrop';
  wrap.innerHTML = `
    <div class="dialog sheet filter-sheet" role="dialog" aria-modal="true" aria-label="Filter">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <h2>Filter</h2>
        <button type="button" class="link" data-act="clear">Očisti</button>
      </div>

      <h3 class="sheet-label">Ocjena</h3>
      <div class="seg" id="fl-score">
        ${MIN_SCORES.map((s) => `<button type="button" data-v="${s.v ?? ''}" class="${draft.minScore === s.v ? 'on' : ''}">${esc(s.label)}</button>`).join('')}
      </div>

      <h3 class="sheet-label">Tko je bio <span class="opt">sam ili s nekim</span></h3>
      <div class="chip-wrap" id="fl-who">
        <button type="button" data-who="" class="chip ${!draft.who ? 'on' : ''}">Svi</button>
        ${state.people.map((p) => `<button type="button" data-who="${esc(p.key)}" class="chip ${draft.who === p.key ? 'on' : ''}">${esc(p.name)}</button>`).join('')}
      </div>

      <h3 class="sheet-label">Kafić ima</h3>
      <div class="check-list" id="fl-feats">
        ${FEATURES.map((f) => `
          <button type="button" class="check-row" role="checkbox" aria-checked="${draft.feats.includes(f.key)}" data-k="${esc(f.key)}">
            <span class="box" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
            <span>${esc(f.label)}</span>
          </button>`).join('')}
      </div>

      <button type="button" class="btn primary block" data-act="apply" id="fl-apply"></button>
    </div>`;

  const sync = () => {
    $$('#fl-score button', wrap).forEach((b) => b.classList.toggle('on', (b.dataset.v === '' ? null : Number(b.dataset.v)) === draft.minScore));
    $$('#fl-who button', wrap).forEach((b) => b.classList.toggle('on', (b.dataset.who || null) === draft.who));
    $$('#fl-feats .check-row', wrap).forEach((r) => r.setAttribute('aria-checked', String(draft.feats.includes(r.dataset.k))));
    const n = filterPlaces(draft).length;
    $('#fl-apply', wrap).textContent = n ? `Prikaži ${placesWord(n)}` : 'Nema takvih kafića';
  };

  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) return close();
    const score = e.target.closest('#fl-score button');
    if (score) { draft.minScore = score.dataset.v === '' ? null : Number(score.dataset.v); return sync(); }
    const whoBtn = e.target.closest('#fl-who button');
    if (whoBtn) { draft.who = whoBtn.dataset.who || null; return sync(); }
    const row = e.target.closest('.check-row');
    if (row) {
      const k = row.dataset.k;
      draft.feats = draft.feats.includes(k) ? draft.feats.filter((x) => x !== k) : [...draft.feats, k];
      return sync();
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'clear') { draft.minScore = null; draft.feats = []; draft.who = null; return sync(); }
    if (act === 'apply') {
      homeState.minScore = draft.minScore;
      homeState.who = draft.who;
      homeState.feats = FEATURE_KEYS.filter((k) => draft.feats.includes(k));
      close();
      onApply();
    }
  });

  sync();
  document.body.appendChild(wrap);
}

// ---------------------------------------------------------------------
//  Karta županija
// ---------------------------------------------------------------------
const SHADES = [
  { min: 1, cls: 'lv1', label: '1' },
  { min: 2, cls: 'lv2', label: '2–3' },
  { min: 4, cls: 'lv3', label: '4–6' },
  { min: 7, cls: 'lv4', label: '7+' },
];
const shadeOf = (n) => [...SHADES].reverse().find((x) => n >= x.min)?.cls || 'lv0';

/**
 * Dio Dalmacije za kafić: npr. 'srednja-obala', 'srednja-otoci',
 * 'izvan' (izvan Dalmacije) ili null (ne zna se gdje je).
 * GPS odlučuje o dijelu; poznati grad odlučuje je li obala ili otok
 * (npr. Trogir je obala, Murter otok, iako je karta pojednostavljena).
 */
function regionOfPlace(p) {
  const city = canonicalCity(p.city || '') || null;
  const cityMacro = city ? MACRO_OF_COUNTY[countyOfCity(city)] : null;
  const gps = regionOfPoint(p.lat, p.lng);
  let macro; let kind;
  if (gps) {
    [macro, kind] = gps.split('-');
  } else {
    const c = countyOfPlace(p);
    if (!c) return null;
    macro = MACRO_OF_COUNTY[c];
    if (!macro) return 'izvan';
    kind = 'obala';
  }
  if (city && cityMacro === macro) kind = ISLAND_CITIES.has(city) ? 'otoci' : 'obala';
  return `${macro}-${kind}`;
}
const regionBy = (id) => REGIONS.find((r) => r.id === id);
/** "Srednji otoci · Srednja Dalmacija" ili "Istarska (izvan Dalmacije)" */
function areaLabel(region, county) {
  if (region && region !== 'izvan') {
    const r = regionBy(region);
    return `${r.name} · ${MACROS.find((m) => m.id === r.macro).name}`;
  }
  if (county) return `${countyName(county)} (izvan Dalmacije)`;
  return 'nije na karti';
}

/** Posjeti po dijelovima Dalmacije (poštuje "tko je bio"). */
function regionCounts(places, who = null) {
  const ids = new Set(places.map((p) => p.id));
  const regionOf = new Map(places.map((p) => [p.id, regionOfPlace(p)]));
  const counts = {};
  const cafes = {};
  const outside = new Map();
  const unknown = new Set();
  for (const v of state.visits) {
    if (!ids.has(v.place_id)) continue;
    if (who && whoOf(v) !== who) continue;
    const r = regionOf.get(v.place_id);
    if (!r) { unknown.add(v.place_id); continue; }
    if (r === 'izvan') { outside.set(v.place_id, (outside.get(v.place_id) || 0) + 1); continue; }
    counts[r] = (counts[r] || 0) + 1;
    (cafes[r] ||= new Set()).add(v.place_id);
  }
  return {
    counts, regionOf,
    cafes: Object.fromEntries(Object.entries(cafes).map(([k, set]) => [k, set.size])),
    outside: [...outside].map(([id, n]) => ({ place: placeById(id), n })).filter((x) => x.place),
    unknown: [...unknown].map(placeById).filter(Boolean),
  };
}

function mapHTML(places, who = null) {
  const { counts, cafes, outside, unknown } = regionCounts(places, who);
  const won = REGIONS.filter((r) => counts[r.id]).length;
  const total = REGIONS.length;
  const outsideVisits = outside.reduce((a, x) => a + x.n, 0);
  return `
    <section class="map-card">
      <div class="map-head">
        <div>
          <span class="map-label">${who ? `${esc(whoName(who))} · osvojeno` : 'Osvojili ste'}</span>
          <b class="map-big">${won}<small> / ${total} dijelova Dalmacije</small></b>
        </div>
        <span class="map-ring" style="--p:${(won / total) * 100}">${Math.round((won / total) * 100)}%</span>
      </div>
      <div class="map-wrap dal-wrap">
        <svg class="hr-map dal-map" viewBox="0 0 ${DAL_W} ${DAL_H}" role="img" aria-label="Karta Dalmacije: obala i otoci sjeverne, srednje i južne Dalmacije">
          ${REGIONS.map((r) => {
            const n = counts[r.id] || 0;
            return `<path class="county region ${shadeOf(n)}" d="${r.d}" data-region="${r.id}" tabindex="0" role="button" aria-label="${esc(r.name)}: ${n ? visitsWord(n) : 'niste bili'}"><title>${esc(r.name)}</title></path>`;
          }).join('')}
        </svg>
      </div>
      <div class="map-legend" aria-hidden="true">
        <span><i class="lv0"></i>0</span>
        ${SHADES.map((x) => `<span><i class="${x.cls}"></i>${x.label}</span>`).join('')}
        <span class="lg-note">posjeta</span>
      </div>
      <div class="region-list">
        ${MACROS.map((m) => `
          <div class="rl-head">${esc(m.name)}</div>
          ${REGIONS.filter((r) => r.macro === m.id).map((r) => `
          <button type="button" class="region-row" data-region="${r.id}">
            <i class="${shadeOf(counts[r.id] || 0)}" aria-hidden="true"></i>
            <span class="rr-name"><b>${esc(r.name)}</b><small>${esc(r.hint)}</small></span>
            <span class="rr-n"><b>${counts[r.id] || 0}</b><small>${cafes[r.id] ? placesWord(cafes[r.id]) : 'posjeta'}</small></span>
          </button>`).join('')}`).join('')}
      </div>
    </section>
    ${outside.length ? `
      <p class="map-unknown">
        Izvan Dalmacije: <b>${visitsWord(outsideVisits)}</b> u ${outside.length === 1 ? '1 kafiću' : `${outside.length} kafića`}
        (${outside.map((x) => `<a href="#/place/${esc(x.place.id)}">${esc(x.place.name)}</a>`).join(', ')}).
      </p>` : ''}
    ${unknown.length ? `
      <p class="map-unknown">
        ${unknown.length === 1 ? '1 kafić nije' : `${unknown.length} kafića nisu`} na karti jer im ne znam gdje su:
        ${unknown.map((p) => `<a href="#/place-edit/${esc(p.id)}">${esc(p.name)}</a>`).join(', ')}. Dodajte im grad ili lokaciju.
      </p>` : ''}`;
}

const mapState = { who: null }; // null = vaš par (zadano)

/** 1 grad, 2 grada, 5 gradova, 21 grad, 22 grada */
function citiesWord(n) {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return `${n} grad`;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return `${n} grada`;
  return `${n} gradova`;
}

/** Posjećeni gradovi za osobu: [{ name, county, visits, cafes }] */
function visitedCities(who) {
  const map = new Map();
  for (const v of state.visits) {
    if (who && whoOf(v) !== who) continue;
    const p = placeById(v.place_id);
    const raw = (p?.city || '').trim();
    if (!raw) continue;
    const name = canonicalCity(raw) || raw;
    const key = name.toLowerCase();
    const row = map.get(key) || { name, county: countyOfPlace(p), area: regionOfPlace(p), visits: 0, cafes: new Set() };
    row.visits += 1;
    row.cafes.add(p.id);
    map.set(key, row);
  }
  return [...map.values()]
    .map((r) => ({ ...r, cafes: r.cafes.size }))
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, 'hr'));
}

function citiesHTML(who) {
  const list = visitedCities(who);
  return `
    <section class="cat-card cities-card">
      <div class="cities-head">
        <div>
          <h2 class="section-title">Gradovi</h2>
          <b class="cities-big">${list.length}</b>
          <span class="muted small">${list.length === 1 ? 'posjećen grad' : 'posjećenih gradova'}</span>
        </div>
        <span class="cities-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V10l4-3v14M9 21V4l6 4v13M15 21v-9l4 2v7"/></svg></span>
      </div>
      ${list.length ? `<ul class="city-list ${list.length > 5 ? 'collapsed' : ''}" id="city-list">${list.map((c, i) => `
        <li class="${i >= 5 ? 'more' : ''}">
          <span class="cl-pos">${i + 1}</span>
          <span class="cl-name"><b>${esc(c.name)}</b><small>${esc(areaLabel(c.area, c.county))}</small></span>
          <span class="cl-n">${c.visits}<small>${c.visits % 10 === 1 && c.visits % 100 !== 11 ? 'posjet' : 'posjeta'}</small></span>
        </li>`).join('')}</ul>
      ${list.length > 5 ? `<button type="button" class="btn ghost block show-all" id="cities-toggle" aria-expanded="false">Prikaži sve gradove (${list.length})</button>` : ''}`
      : '<p class="muted small">Još nema posjeta s upisanim gradom.</p>'}
    </section>`;
}

/** Ladica: čija se karta gleda (osobe pa zajednički profili). */
function openWhoSheet(current, onPick) {
  const row = (k) => `
    <button type="button" class="who-row ${k === current ? 'on' : ''}" data-who="${esc(k)}" role="radio" aria-checked="${k === current}">
      ${avatar(k, 'xs')}<span>${esc(whoName(k))}</span>
      <svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
    </button>`;
  const wrap = document.createElement('div');
  wrap.className = 'dialog-backdrop';
  wrap.innerHTML = `
    <div class="dialog sheet who-sheet" role="dialog" aria-modal="true" aria-label="Čija karta">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head"><h2>Čija karta?</h2></div>
      ${knownGroups().length ? `<h3 class="sheet-label">Zajedno</h3><div class="who-rows" role="radiogroup">${knownGroups().map(row).join('')}</div>` : ''}
      <h3 class="sheet-label">Osobe</h3>
      <div class="who-rows" role="radiogroup">${state.people.map((p) => row(p.key)).join('')}</div>
      <button type="button" class="btn link-btn block" data-close>Zatvori</button>
    </div>`;
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    const b = e.target.closest('[data-who]');
    if (b) { wrap.remove(); onPick(b.dataset.who); }
  });
  document.body.appendChild(wrap);
}

function viewMap() {
  if (!mapState.who || !validWho(mapState.who)) mapState.who = defaultWho();
  view.innerHTML = `
    <div class="map-top">
      <h1 class="page-title">Karta Dalmacije</h1>
      ${allProfiles().length ? `<button type="button" class="filter-btn map-filter-btn" id="map-who-btn" aria-haspopup="dialog" aria-label="Čija karta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>` : ''}
    </div>
    <div id="map-who-now"></div>
    <div id="map-slot"></div>`;
  const paint = () => {
    $('#map-slot').innerHTML = mapHTML(state.places, mapState.who) + citiesHTML(mapState.who);
    $('#map-who-now').innerHTML = mapState.who ? `
      <button type="button" class="map-who-now" data-open-who>
        ${avatar(mapState.who, 'xs')}
        <span><small>Gledate kartu</small><b>${esc(whoName(mapState.who))}</b></span>
        <em>Promijeni</em>
      </button>` : '';
  };
  paint();
  const choose = () => openWhoSheet(mapState.who, (k) => { mapState.who = k; paint(); });
  $('#map-who-btn')?.addEventListener('click', choose);
  $('#map-who-now').addEventListener('click', (e) => { if (e.target.closest('[data-open-who]')) choose(); });
  $('#map-slot').addEventListener('click', (e) => {
    const t = e.target.closest('#cities-toggle');
    if (t) {
      const ul = $('#city-list');
      const open = ul.classList.toggle('collapsed') === false;
      t.setAttribute('aria-expanded', String(open));
      t.textContent = open ? 'Prikaži manje' : `Prikaži sve gradove (${ul.children.length})`;
      return;
    }
    const c = e.target.closest('[data-region]');
    if (c) openRegion(c.dataset.region, state.places, mapState.who);
  });
  $('#map-slot').addEventListener('keydown', (e) => {
    const c = e.target.closest('path[data-region]');
    if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openRegion(c.dataset.region, state.places, mapState.who); }
  });
}

/** Ladica s kafićima u dijelu Dalmacije. */
function openRegion(id, places, who = null) {
  const r = regionBy(id);
  if (!r) return;
  const { counts, regionOf } = regionCounts(places, who);
  const here = places.filter((p) => regionOf.get(p.id) === id && state.visits.some((v) => v.place_id === p.id && (!who || whoOf(v) === who)))
    .sort((a, b) => (statsOf(b.id).overall ?? 0) - (statsOf(a.id).overall ?? 0));
  const wrap = document.createElement('div');
  wrap.className = 'dialog-backdrop';
  wrap.innerHTML = `
    <div class="dialog sheet county-sheet" role="dialog" aria-modal="true" aria-label="${esc(r.name)}">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <h2>${esc(r.name)}</h2>
        <span class="muted small">${counts[id] ? visitsWord(counts[id]) : ''}</span>
      </div>
      ${here.length ? `<div class="county-list">${here.map((p) => {
        const st = statsOf(p.id);
        return `<a href="#/place/${esc(p.id)}" class="county-row">
          <span><b>${esc(p.name)}</b><small>${esc([p.city, visitsWord(st.visitCount)].filter(Boolean).join(' · '))}</small></span>
          <span class="badge tier-${tier(st.overall)}"><b>${fmt(st.overall)}</b></span>
        </a>`;
      }).join('')}</div>`
      : `<p class="muted center pad">Ovdje još niste bili na kavi.</p>`}
      <button type="button" class="btn link-btn block" data-close>Zatvori</button>
    </div>`;
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-close]') || e.target.closest('a')) wrap.remove();
  });
  document.body.appendChild(wrap);
}

function featureTags(p) {
  const f = featuresOf(p);
  return f.length ? `<span class="pc-tags">${f.map((k) => `<span class="tag">${esc(featureLabel(k))}</span>`).join('')}</span>` : '';
}

function placeCard(p) {
  const st = statsOf(p.id);
  const meta = [p.city, st.visitCount ? visitsWord(st.visitCount) : 'bez ocjene'].filter(Boolean).join(' · ');
  return `
    <div class="pcard">
      <a class="pc-link" href="#/place/${esc(p.id)}">
        <span class="thumb"><img src="icons/cat-cream.png" alt="" width="34" height="31"></span>
        <span class="pc-body">
          <span class="pc-name">${esc(p.name)}</span>
          <span class="pc-meta">${esc(meta)}${st.lastVisit ? ` · ${esc(relDate(st.lastVisit))}` : ''}</span>
          ${featureTags(p)}
        </span>
        <span class="badge tier-${tier(st.overall)}">
          <b>${fmt(st.overall)}</b>
          ${starsDisplay(st.overall, 'xs')}
        </span>
      </a>
      ${favButton(p, 'on-card')}
    </div>`;
}

// ---------------------------------------------------------------------
//  Ekran: jedan kafić
// ---------------------------------------------------------------------
function viewPlace(id) {
  const p = placeById(id);
  if (!p) {
    view.innerHTML = `<div class="empty"><p>Taj kafić više ne postoji.</p><a class="btn primary" href="#/">Natrag na kafiće</a></div>`;
    return;
  }
  setAddTarget(`#/add?place=${encodeURIComponent(id)}`);

  const st = statsOf(id);
  const rated = RATINGS.filter((c) => st.cats[c.key] != null);
  const visits = state.visits.filter((v) => v.place_id === id);
  const spent = moneyEntries(state.visits, state.expenses).filter((e) => e.place_id === id).reduce((t, e) => t + e.amount, 0);

  view.innerHTML = `
    <div class="place-top">
      <a class="back" href="#/">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Kafići
      </a>
      ${favButton(p, 'big')}
    </div>

    <section class="place-head">
      <div class="ph-text">
        <h1>${esc(p.name)}</h1>
        <p class="muted">${esc([p.city, visitsWord(st.visitCount)].filter(Boolean).join(' · '))}</p>
        ${locationSummary(p) ? `<p class="loc-line">${esc(locationSummary(p))}</p>` : ''}
        ${spent > 0 ? `<p class="spent-line">Ukupno potrošeno: <b>${esc(fmtEur(Math.round(spent * 100) / 100))}</b></p>` : ''}
        ${featureTags(p)}
      </div>
      <div class="badge big tier-${tier(st.overall)}">
        <b>${fmt(st.overall)}</b>
        ${starsDisplay(st.overall, 'xs')}
      </div>
    </section>

    <div class="quick-actions">
      <a class="qa" href="${esc(mapsLink(p))}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>
        Karta
      </a>
      <a class="qa" href="#/place-edit/${esc(p.id)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>
        Uredi kafić
      </a>
      <a class="qa primary" href="#/add?place=${encodeURIComponent(p.id)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
        Novi posjet
      </a>
    </div>

    ${rated.length ? `
    <section class="cat-card">
      <h2 class="section-title">Ocjene</h2>
      <ul class="bars">
        ${rated.map((c) => {
          const v = st.cats[c.key];
          return `<li>
            <span class="bar-label">${esc(c.label)}</span>
            <span class="bar"><i style="width:${(v / 5) * 100}%"></i></span>
            <b class="bar-val">${fmt(v)}</b>
          </li>`;
        }).join('')}
      </ul>
    </section>` : ''}

    <h2 class="section-title">Posjeti</h2>
    ${visits.length ? `<div class="visits">${visits.map(visitCard).join('')}</div>`
      : `<p class="muted">Još nema posjeta. Dodajte prvi gumbom „Novi posjet”.</p>`}
  `;

  $$('[data-del]', view).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const v = state.visits.find((x) => x.id === btn.dataset.del);
      if (!v) return;
      if (!(await askConfirm(`Obrisati posjet od ${fmtLong(v.visit_date)}?`, { ok: 'Obriši', danger: true }))) return;
      try {
        await state.db.deleteVisit(v);
        await refresh();
        toast('Posjet je obrisan');
        viewPlace(id);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
}

function visitCard(v) {
  const ov = overallOf(v);
  const chips = RATINGS
    .filter((c) => v.ratings?.[c.key] != null)
    .map((c) => `<li><span>${esc(c.label)}</span><b>${esc(v.ratings[c.key])}</b></li>`)
    .join('');
  return `
    <article class="visit">
      <header>
        <span class="v-date">${esc(fmtLong(v.visit_date))}<span class="who-chip ${isGroup(whoOf(v)) ? 'w-group' : ''}">${avatar(whoOf(v), 'xxs')}${esc(whoShort(whoOf(v)))}</span></span>
        <span class="v-score">${starsDisplay(ov, 'sm')}<b>${fmt(ov)}</b></span>
      </header>
      ${v.amount > 0 ? `<p class="v-amount">Potrošili smo <b>${esc(fmtEur(v.amount))}</b></p>` : ''}
      ${chips ? `<ul class="rchips">${chips}</ul>` : ''}
      ${v.note ? `<p class="v-note">${esc(v.note)}</p>` : ''}
      <footer>
        <a href="#/visit/${esc(v.id)}">Uredi</a>
        <button type="button" class="link danger" data-del="${esc(v.id)}">Obriši</button>
      </footer>
    </article>`;
}

// ---------------------------------------------------------------------
//  Zajednički dijelovi formi
// ---------------------------------------------------------------------
function rateRow(c, value) {
  return `<div class="rate-row">
    <div class="rate-label"><b>${esc(c.label)}</b><small>${esc(c.hint || '')}</small></div>
    ${starsInput(c.key, value)}
  </div>`;
}

function formHeader(title, backHref) {
  return `
    <div class="form-head">
      <a class="icon-btn" href="${backHref}" aria-label="Odustani">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </a>
      <h1>${esc(title)}</h1>
      <span class="icon-btn-spacer"></span>
    </div>`;
}

/** Iznos: kad se izađe iz polja, "5" -> "5,00", "5,2" -> "5,20". */
function bindMoneyField(input) {
  if (!input) return;
  input.addEventListener('blur', () => {
    const n = parseAmount(input.value);
    if (n != null && !Number.isNaN(n)) input.value = amountInputValue(n);
  });
}

/** Prijedlozi postojećih kafića dok se piše naziv (od 2 slova). */
function bindPlaceSuggest(root, id) {
  const input = root.querySelector('#' + id);
  const list = root.querySelector(`#${id}-list`);
  let items = [];
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    const q = norm(input.value);
    if (q.length < 2) return close();
    const scored = [];
    for (const p of state.places) {
      const k = norm(p.name);
      let r = -1;
      if (k === q) r = 0;
      else if (k.startsWith(q)) r = 1;
      else if (k.split(/[\s-]+/).some((w) => w.startsWith(q))) r = 2;
      else if (k.includes(q)) r = 3;
      if (r >= 0) scored.push([r, p]);
    }
    scored.sort((a, b) => a[0] - b[0] || (statsOf(b[1].id).lastVisit || '').localeCompare(statsOf(a[1].id).lastVisit || '') || a[1].name.localeCompare(b[1].name, 'hr'));
    items = scored.slice(0, 6).map((x) => x[1]);
    if (!items.length || (items.length === 1 && norm(items[0].name) === q)) return close();
    list.innerHTML = items.map((p, i) => {
      const st = statsOf(p.id);
      return `<li role="option" data-i="${i}">
        <span class="ps-name"><b>${esc(p.name)}</b><small>${esc([p.city, st.visitCount ? visitsWord(st.visitCount) : ''].filter(Boolean).join(' · '))}</small></span>
        ${st.overall != null ? `<span class="badge tier-${tier(st.overall)}"><b>${fmt(st.overall)}</b></span>` : ''}
      </li>`;
    }).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const pick = (p) => {
    input.value = p.name;
    close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  };
  input.addEventListener('input', (e) => { if (e.isTrusted) open(); });
  input.addEventListener('focus', open);
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();
    pick(items[Number(li.dataset.i)]);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !list.hidden && items.length) { e.preventDefault(); pick(items[0]); }
    if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
}

/** Polje Grad s prijedlozima od 2 slova i upozorenjem za nepoznat grad. */
function cityFieldHTML(id, value) {
  return `
    <div class="city-field" id="${id}-wrap">
      <input id="${id}" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words" placeholder="Počnite pisati, npr. Sp…" value="${esc(value || '')}"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list">
      <ul class="city-suggest" id="${id}-list" role="listbox" hidden></ul>
      <p class="city-warn" id="${id}-warn" hidden></p>
    </div>`;
}

function bindCityField(root, id) {
  const input = root.querySelector('#' + id);
  const list = root.querySelector(`#${id}-list`);
  const warn = root.querySelector(`#${id}-warn`);
  const used = () => [...new Set(state.places.map((p) => (p.city || '').trim()).filter(Boolean))];
  let items = [];

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const check = () => {
    const v = input.value.trim();
    // nepoznat grad: upozori (možda je tipfeler), ali dopusti spremanje
    const known = !v || canonicalCity(v) || used().some((c) => c.toLowerCase() === v.toLowerCase() && canonicalCity(c));
    warn.hidden = !!known;
    warn.textContent = known ? '' : `„${v}” nije na popisu gradova, pa se kafić neće vidjeti na karti. Provjerite je li dobro napisano ili dodajte lokaciju.`;
  };
  const pick = (name) => {
    input.value = name;
    close();
    check();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const open = () => {
    items = suggestCities(input.value, used());
    const v = input.value.trim().toLowerCase();
    if (!items.length || (items.length === 1 && items[0].toLowerCase() === v)) { close(); return; }
    list.innerHTML = items.map((n, i) => `<li role="option" data-i="${i}">${esc(n)}</li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  input.addEventListener('input', () => { open(); warn.hidden = true; });
  input.addEventListener('focus', open);
  // pointerdown prije blur-a, da dodir na prijedlog ne zatvori popis prerano
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();
    pick(items[Number(li.dataset.i)]);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !list.hidden && items.length) { e.preventDefault(); pick(items[0]); }
    if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      close();
      // ako je upisano bez kvačica ili malim slovima, ispravi u pravo ime
      const fixed = canonicalCity(input.value);
      if (fixed && fixed !== input.value.trim()) input.value = fixed;
      check();
    }, 120);
  });
  check();
  return { refresh: check };
}

// ---------------------------------------------------------------------
//  Ekran: novi / uredi posjet
// ---------------------------------------------------------------------
function viewVisitForm({ placeId, visitId, wishId }) {
  const editing = visitId ? state.visits.find((v) => v.id === visitId) : null;
  if (visitId && !editing) {
    view.innerHTML = `<div class="empty"><p>Taj posjet više ne postoji.</p><a class="btn primary" href="#/">Natrag</a></div>`;
    return;
  }
  const lockedPlace = editing ? placeById(editing.place_id) : placeId ? placeById(placeId) : null;
  if ((editing || placeId) && !lockedPlace) {
    view.innerHTML = `<div class="empty"><p>Kafić nije pronađen.</p><a class="btn primary" href="#/">Natrag</a></div>`;
    return;
  }

  const ratings = {};
  for (const k of CAT_KEYS) if (editing?.ratings?.[k] != null) ratings[k] = editing.ratings[k];
  // pića: kod novog posjeta kava je označena; kod uređivanja ona koja su ocijenjena
  const drinksOn = new Set(editing ? DRINK_KEYS.filter((k) => ratings[k] != null) : ['kava']);
  if (editing && !drinksOn.size) drinksOn.add('kava');
  let date = editing?.visit_date || todayISO();
  const fromWish = !editing && !lockedPlace && wishId ? state.wishes.find((w) => w.id === wishId) : null;
  const back = lockedPlace ? `#/place/${lockedPlace.id}` : fromWish ? '#/wishes' : '#/';

  view.innerHTML = `
    ${formHeader(editing ? 'Uredi posjet' : 'Novi posjet', back)}
    <form id="f" class="form" novalidate>
      <span class="label-text">Tko je bio?</span>
      ${whoPicker(editing ? whoOf(editing) : defaultWho(), 'f-who')}

      ${lockedPlace ? `
        <div class="locked-place">
          <span class="muted small">Kafić</span>
          <b>${esc(lockedPlace.name)}</b>
        </div>` : `
        <label for="f-name">Kafić</label>
        <div class="city-field">
          <input id="f-name" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words" placeholder="Npr. Kavana Mali Mir" value="${esc(fromWish?.name || '')}" required
            role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="f-name-list">
          <ul class="city-suggest place-suggest" id="f-name-list" role="listbox" hidden></ul>
        </div>
        <div id="pick-wrap" hidden>
          <label for="f-pick">Koji od njih?</label>
          <select id="f-pick"></select>
        </div>
        <p class="hint-line" id="place-hint"></p>`}

      <label for="f-city">Grad</label>
      ${cityFieldHTML('f-city', lockedPlace?.city || fromWish?.city || '')}

      <span class="label-text">Lokacija</span>
      ${locationFieldHTML('f')}

      <span class="label-text">Datum posjeta</span>
      <button type="button" class="date-field" id="f-date">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
        <span id="f-date-text"></span>
      </button>

      <div class="rate-head">
        <span class="label-text">Što ste pili?</span>
        <span class="live-score" id="live-score"></span>
      </div>
      <div class="drink-chips" id="f-drinks" role="group" aria-label="Što ste pili">
        ${DRINKS.map((d) => `<button type="button" class="chip ${drinksOn.has(d.key) ? 'on' : ''}" data-drink="${d.key}" aria-pressed="${drinksOn.has(d.key)}">${esc(d.label)}</button>`).join('')}
      </div>
      <div class="rate-list drink-rates">
        ${DRINKS.map((d) => `<div data-drink-row="${d.key}" ${drinksOn.has(d.key) ? '' : 'hidden'}>${rateRow(d, ratings[d.key])}</div>`).join('')}
      </div>

      <span class="label-text rate-sub">Ocjene kafića</span>
      <div class="rate-list">${CATEGORIES.map((c) => rateRow(c, ratings[c.key])).join('')}</div>
      <p class="hint-line">Ocijenite samo ono što želite. Dodir na istu zvjezdicu briše ocjenu.</p>

      <label for="f-note">Komentar <span class="opt">neobavezno</span></label>
      <textarea id="f-note" rows="3" maxlength="500" placeholder="Npr. što ste pili, kako je bilo…">${esc(editing?.note || '')}</textarea>

      <label for="f-amount">Potrošili smo <span class="opt">neobavezno</span></label>
      <div class="money-input">
        <input id="f-amount" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(amountInputValue(editing?.amount))}">
        <span aria-hidden="true">€</span>
      </div>

      <span class="label-text">Što kafić ima</span>
      <div id="f-features">${featureSwitches(lockedPlace ? featuresOf(lockedPlace) : [])}</div>

      <p class="form-error" id="f-error" role="alert"></p>
      <div class="save-bar">
        <button class="btn primary block" id="f-save" type="submit">Spremi posjet</button>
      </div>
    </form>`;

  const form = $('#f');
  bindSwitches(form);
  const cityField = bindCityField(form, 'f-city');
  bindMoneyField($('#f-amount'));
  const loc = bindLocationField(form, 'f', lockedPlace);
  const getWho = bindWhoPicker(form, 'f-who', editing ? whoOf(editing) : defaultWho());

  // ---- datum (kalendar) ----
  const paintDate = () => {
    const rel = relDate(date);
    $('#f-date-text').innerHTML = `${esc(fmtLong(date))}${rel === 'danas' || rel === 'jučer' ? ` <small>${rel}</small>` : ''}`;
  };
  paintDate();
  $('#f-date').addEventListener('click', () =>
    openCalendar({ value: date, onPick: (iso) => { date = iso; paintDate(); } })
  );

  // ---- odabir kafića: postojeći ili novi ----
  let chosenPlace = lockedPlace || null;
  const nameInput = $('#f-name');
  const applyPlace = (p) => {
    // kad se prepozna postojeći kafić, popuni njegov grad i što ima
    $('#f-city').value = p?.city || '';
    cityField.refresh();
    setSwitches(form, p ? featuresOf(p) : []);
    loc.set(p);
  };
  const syncPlace = () => {
    if (lockedPlace) return;
    const typed = nameInput.value.trim().toLowerCase();
    const matches = typed ? state.places.filter((p) => p.name.trim().toLowerCase() === typed) : [];
    const before = chosenPlace;
    const pickWrap = $('#pick-wrap');
    if (matches.length > 1) {
      pickWrap.hidden = false;
      $('#f-pick').innerHTML = matches.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.city ? ' – ' + esc(p.city) : ''}</option>`).join('');
      if (!matches.includes(chosenPlace)) chosenPlace = matches[0];
      $('#f-pick').value = chosenPlace.id;
      $('#f-pick').onchange = (e) => { chosenPlace = placeById(e.target.value); applyPlace(chosenPlace); };
    } else {
      pickWrap.hidden = true;
      chosenPlace = matches[0] || null;
    }
    if (chosenPlace !== before) applyPlace(chosenPlace);
    $('#place-hint').textContent = chosenPlace
      ? 'Ovaj kafić već postoji, posjet se dodaje njemu.'
      : typed ? 'Novi kafić.' : '';
  };
  nameInput?.addEventListener('input', syncPlace);
  if (nameInput) bindPlaceSuggest(form, 'f-name');
  if (fromWish) syncPlace();

  // ---- zvjezdice + ocjena uživo ----
  const updateLive = () => {
    const vals = Object.values(ratings);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    $('#live-score').innerHTML = avg == null ? '' : `${starsDisplay(avg, 'sm')} <b>${fmt(avg)}</b>`;
  };
  form.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-drink]');
    if (chip) {
      const k = chip.dataset.drink;
      const on = !drinksOn.has(k);
      if (on) drinksOn.add(k); else { drinksOn.delete(k); delete ratings[k]; }
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-pressed', String(on));
      const row = form.querySelector(`[data-drink-row="${k}"]`);
      row.hidden = !on;
      if (!on) $$('.star-btn', row).forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
      updateLive();
      return;
    }
    const btn = e.target.closest('.star-btn');
    if (!btn) return;
    const box = btn.closest('.star-input');
    const key = box.dataset.key;
    const n = Number(btn.dataset.n);
    if (ratings[key] === n) delete ratings[key];
    else ratings[key] = n;
    $$('.star-btn', box).forEach((b) => {
      const on = ratings[key] != null && Number(b.dataset.n) <= ratings[key];
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(Number(b.dataset.n) === ratings[key]));
    });
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* ništa */ } }
    updateLive();
  });
  updateLive();

  // ---- spremanje ----
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#f-error');
    errEl.textContent = '';
    const name = lockedPlace ? lockedPlace.name : nameInput.value.trim();
    const city = canonicalCity($('#f-city').value) || $('#f-city').value.trim();
    const feats = readSwitches(form);
    const where = loc.get();
    if (!getWho()) { errEl.textContent = 'Odaberite tko je bio na kavi.'; $('#f-who').scrollIntoView({ block: 'center' }); return; }
    if (!name) { errEl.textContent = 'Upišite naziv kafića.'; nameInput?.focus(); return; }
    if (!Object.keys(ratings).length) { errEl.textContent = 'Ocijenite barem jedno piće ili jednu kategoriju.'; return; }
    const amount = parseAmount($('#f-amount').value);
    if (Number.isNaN(amount)) { errEl.textContent = 'Iznos upišite kao broj, npr. 6,50'; $('#f-amount').focus(); return; }

    if (!editing && chosenPlace) {
      const dup = state.visits.find((v) => v.place_id === chosenPlace.id && v.visit_date === date);
      if (dup && (await askConfirm('Za taj dan već postoji posjet ovog kafića. Želite li urediti njega?', { ok: 'Uredi postojeći', cancel: 'Dodaj novi' }))) {
        location.hash = `#/visit/${dup.id}`;
        return;
      }
    }

    const btn = $('#f-save');
    btn.disabled = true;
    btn.textContent = 'Spremam…';
    try {
      let place = chosenPlace;
      if (!place) {
        place = await state.db.createPlace({ name, city: city || null, tags: feats, ...where });
      } else if ((place.city || '') !== city || !sameSet(featuresOf(place), feats) || locationChanged(place, where)) {
        // grad, lokacija ili "što ima" su promijenjeni -> spremi uz kafić (vidi i ona)
        await state.db.updatePlace(place.id, placePatch(place, { city: city || null, features: feats, ...where }));
      }

      const payload = { place_id: place.id, visit_date: date, ratings: { ...ratings }, amount, who: getWho(), note: $('#f-note').value.trim() || null };
      if (!editing) rememberWho(payload.who);
      if (editing) await state.db.updateVisit(editing.id, payload);
      else await state.db.createVisit(payload);

      // posjećen kafić s liste želja -> makni ga s liste
      let leftWishlist = false;
      if (!editing) {
        const key = name.trim().toLowerCase();
        for (const w of state.wishes) {
          if (w.id === fromWish?.id || w.name.trim().toLowerCase() === key) {
            await state.db.deleteWish(w.id);
            leftWishlist = true;
          }
        }
      }

      await refresh();
      toast(leftWishlist ? 'Spremljeno i maknuto s liste želja' : 'Spremljeno');
      location.hash = `#/place/${place.id}`;
    } catch (err) {
      console.error(err);
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Spremi posjet';
    }
  });
}

// ---------------------------------------------------------------------
//  Ekran: uredi kafić
// ---------------------------------------------------------------------
function viewPlaceEdit(id) {
  const p = placeById(id);
  if (!p) {
    view.innerHTML = `<div class="empty"><p>Kafić nije pronađen.</p><a class="btn primary" href="#/">Natrag</a></div>`;
    return;
  }

  view.innerHTML = `
    ${formHeader('Uredi kafić', `#/place/${p.id}`)}
    <form id="pf" class="form" novalidate>
      <label for="p-name">Naziv</label>
      <input id="p-name" value="${esc(p.name)}" autocapitalize="words" required>
      <label for="p-city">Grad</label>
      ${cityFieldHTML('p-city', p.city || '')}
      <span class="label-text">Lokacija</span>
      ${locationFieldHTML('p')}
      <span class="label-text">Što kafić ima</span>
      ${featureSwitches(featuresOf(p))}
      <p class="form-error" id="p-error" role="alert"></p>
      <button class="btn ghost danger block" type="button" id="p-del">Obriši kafić</button>
      <div class="save-bar">
        <button class="btn primary block" type="submit">Spremi</button>
      </div>
    </form>`;

  const form = $('#pf');
  bindSwitches(form);
  bindCityField(form, 'p-city');
  const loc = bindLocationField(form, 'p', p);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#p-name').value.trim();
    const err = $('#p-error');
    if (!name) { err.textContent = 'Naziv ne može biti prazan.'; return; }
    try {
      await state.db.updatePlace(id, placePatch(p, {
        name, city: canonicalCity($('#p-city').value) || $('#p-city').value.trim() || null, features: readSwitches(form), ...loc.get(),
      }));
      await refresh();
      toast('Spremljeno');
      location.hash = `#/place/${id}`;
    } catch (ex) {
      err.textContent = ex.message;
    }
  });

  $('#p-del').addEventListener('click', async () => {
    const n = statsOf(id).visitCount;
    const msg = n
      ? `Obrisati „${p.name}” i ${visitsWord(n)} s ocjenama? To se ne može vratiti.`
      : `Obrisati „${p.name}”?`;
    if (!(await askConfirm(msg, { ok: 'Obriši', danger: true }))) return;
    try {
      await state.db.deletePlace(id);
      await refresh();
      toast('Kafić je obrisan');
      location.hash = '#/';
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------
//  Ekran: rang lista
// ---------------------------------------------------------------------
const RANK_SIZE = 10;

function viewRanking() {
  // poredak po ocjeni ZADNJEG posjeta (ako se kafić pokvari, pada)
  const rows = state.places
    .map((p) => ({ p, st: statsOf(p.id) }))
    .filter((x) => x.st.lastScore != null)
    .sort((a, b) =>
      b.st.lastScore - a.st.lastScore ||
      (b.st.lastScoreDate || '').localeCompare(a.st.lastScoreDate || '') ||
      a.p.name.localeCompare(b.p.name, 'hr'))
    .slice(0, RANK_SIZE);

  const trend = (st) => {
    if (st.prevScore == null) return '';
    const d = Math.round((st.lastScore - st.prevScore) * 10) / 10;
    if (d === 0) return '';
    return `<span class="trend ${d > 0 ? 'up' : 'down'}" title="Prije ${fmt(st.prevScore)}">${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}</span>`;
  };

  view.innerHTML = `
    <h1 class="page-title">Rang lista</h1>
    <p class="list-meta">Top ${RANK_SIZE} · po ocjeni zadnjeg posjeta</p>
    <ol class="rank">
      ${rows.length ? rows.map((x, i) => `
        <li>
          <a class="rank-row ${i < 3 ? 'top top' + (i + 1) : ''}" href="#/place/${esc(x.p.id)}">
            <span class="pos">${i + 1}</span>
            <span class="rname">
              <b>${esc(x.p.name)}${x.p.favorite ? ` <span class="mini-heart" aria-label="favorit">${HEART}</span>` : ''}</b>
              <small>${esc([x.p.city, `zadnji put ${relDate(x.st.lastScoreDate)}`].filter(Boolean).join(' · '))}</small>
            </span>
            <span class="rval">
              <b>${fmt(x.st.lastScore)}</b>
              ${trend(x.st) || starsDisplay(x.st.lastScore, 'xs')}
            </span>
          </a>
        </li>`).join('')
      : `<li class="muted center pad">Još nema ocijenjenih kafića. Dodajte prvi posjet gumbom +.</li>`}
    </ol>`;
}

// ---------------------------------------------------------------------
//  Ekran: lista želja (redoslijed 1, 2, 3...)
// ---------------------------------------------------------------------
const ICON_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
const ICON_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

const ICON_BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10a1 1 0 0 1 1 1v16l-6-4-6 4v-16a1 1 0 0 1 1-1z"/></svg>';

/** Lista želja (prikazuje se kao kartica "Želje" na Kafićima). */
function wishesHTML(list, searching) {
  const all = state.wishes;
  const add = `<a class="wish-add" href="#/wish-add">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Dodaj kafić na listu želja
    </a>`;
  if (!list.length) {
    return searching
      ? `<p class="muted center pad">Nijedna želja ne odgovara pretrazi.</p>`
      : `${add}<div class="empty">
          <h2>Lista želja je prazna</h2>
          <p class="muted">Dodajte kafiće koje želite isprobati. Kad ih posjetite, sami prelaze u Kafiće.</p>
        </div>`;
  }
  return `${add}
    <ol class="wishes">
      ${list.map((w) => {
        const i = all.indexOf(w);
        return `
        <li class="wish ${i === 0 ? 'first' : ''}" data-id="${esc(w.id)}">
          <span class="w-pos">${i + 1}</span>
          <div class="w-body">
            <b class="w-name">${esc(w.name)}</b>
            ${w.city ? `<span class="w-city">${esc(w.city)}</span>` : ''}
            ${w.note ? `<p class="w-note">${esc(w.note)}</p>` : ''}
            <div class="w-actions">
              <a class="w-go" href="#/add?wish=${encodeURIComponent(w.id)}">Posjetili smo</a>
              <a href="#/wish/${esc(w.id)}">Uredi</a>
              <a href="${esc(mapsLink({ name: w.name, city: w.city }))}" target="_blank" rel="noopener">Karta</a>
            </div>
          </div>
          <div class="w-move">
            <button type="button" class="w-arrow" data-move="-1" ${i === 0 || searching ? 'disabled' : ''} aria-label="Pomakni gore">${ICON_UP}</button>
            <button type="button" class="w-arrow" data-move="1" ${i === all.length - 1 || searching ? 'disabled' : ''} aria-label="Pomakni dolje">${ICON_DOWN}</button>
          </div>
        </li>`;
      }).join('')}
    </ol>`;
}

async function moveWish(id, dir, rerender) {
  const ids = state.wishes.map((w) => w.id);
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  // odmah prikaži novi redoslijed, pa spremi
  state.wishes = ids.map((x) => state.wishes.find((w) => w.id === x));
  rerender();
  $(`.wish[data-id="${CSS.escape(id)}"]`)?.classList.add('moved');
  try {
    await state.db.reorderWishes(ids);
  } catch (err) {
    toast(err.message, 'error');
    await refresh();
    rerender();
  }
}

function viewWishForm({ wishId }) {
  const editing = wishId ? state.wishes.find((w) => w.id === wishId) : null;
  if (wishId && !editing) {
    view.innerHTML = `<div class="empty"><p>Ta želja više ne postoji.</p><a class="btn primary" href="#/wishes">Natrag</a></div>`;
    return;
  }
  view.innerHTML = `
    ${formHeader(editing ? 'Uredi želju' : 'Nova želja', '#/wishes')}
    <form id="wf" class="form" novalidate>
      <label for="w-name">Kafić</label>
      <input id="w-name" autocomplete="off" autocapitalize="words" placeholder="Npr. Café Botanica" value="${esc(editing?.name || '')}" required>
      <p class="hint-line" id="w-hint"></p>
      <label for="w-city">Grad</label>
      ${cityFieldHTML('w-city', editing?.city || '')}
      <label for="w-note">Zašto ga želimo <span class="opt">neobavezno</span></label>
      <textarea id="w-note" rows="2" maxlength="200" placeholder="Npr. kažu da imaju najbolji kolač od sira">${esc(editing?.note || '')}</textarea>
      ${editing ? '' : '<p class="hint-line">Novi kafić ide na dno liste. Strelicama ga poslije pomaknete gore.</p>'}
      <p class="form-error" id="w-error" role="alert"></p>
      ${editing ? '<button class="btn ghost danger block" type="button" id="w-del">Makni s liste želja</button>' : ''}
      <div class="save-bar">
        <button class="btn primary block" type="submit">Spremi</button>
      </div>
    </form>`;

  const nameInput = $('#w-name');
  nameInput.addEventListener('input', () => {
    const key = nameInput.value.trim().toLowerCase();
    const visited = key && state.places.find((p) => p.name.trim().toLowerCase() === key);
    $('#w-hint').textContent = visited ? 'Ovaj kafić ste već posjetili, nalazi se u Kafićima.' : '';
  });

  bindCityField($('#wf'), 'w-city');
  $('#wf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) { $('#w-error').textContent = 'Upišite naziv kafića.'; nameInput.focus(); return; }
    const data = { name, city: canonicalCity($('#w-city').value) || $('#w-city').value.trim(), note: $('#w-note').value.trim() };
    try {
      if (editing) await state.db.updateWish(editing.id, data);
      else await state.db.createWish(data);
      await refresh();
      toast(editing ? 'Spremljeno' : 'Dodano na listu želja');
      location.hash = '#/wishes';
    } catch (err) {
      $('#w-error').textContent = err.message;
    }
  });

  $('#w-del')?.addEventListener('click', async () => {
    if (!(await askConfirm(`Maknuti „${editing.name}” s liste želja?`, { ok: 'Makni', danger: true }))) return;
    try {
      await state.db.deleteWish(editing.id);
      await refresh();
      toast('Maknuto s liste želja');
      location.hash = '#/wishes';
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------
//  Ekran: novčanik
// ---------------------------------------------------------------------
/** Statistika jednog profila (osoba 'zaja' ili ekipa 'marijana+zaja'). Samo točno ta ekipa. */
function profileStats(key) {
  key = normWho(key);
  const visits = state.visits.filter((v) => whoOf(v) === key);
  const entries = moneyEntries(state.visits, state.expenses).filter((e) => normWho(e.who) === key);
  const today = todayISO();
  const counts = new Map();
  for (const v of visits) counts.set(v.place_id, (counts.get(v.place_id) || 0) + 1);
  let favId = null;
  for (const [id, n] of counts) if (!favId || n > counts.get(favId)) favId = id;
  return {
    visits,
    entries,
    visitCount: visits.length,
    placeCount: counts.size,
    avgGiven: mean(visits.map(overallOf)),
    favPlace: favId ? placeById(favId) : null,
    favCount: favId ? counts.get(favId) : 0,
    money: totals(entries, today),
  };
}

function profileCard(key, wide = false) {
  const st = profileStats(key);
  return `
    <a class="prof-card ${wide ? 'wide' : ''} ${toneOf(key)}" href="#/profile/${esc(key)}">
      <span class="prof-label">${esc(whoName(key))}</span>
      <b class="prof-big">${st.visitCount}<small>${st.visitCount % 10 === 1 && st.visitCount % 100 !== 11 ? 'posjet' : 'posjeta'}</small></b>
      <span class="prof-line">Ovaj mjesec ${esc(fmtEur(st.money.month))}</span>
      <span class="prof-photo">${avatar(key, wide ? 'lg' : 'xl')}</span>
    </a>`;
}

function viewProfiles() {
  const all = moneyEntries(state.visits, state.expenses);
  const t = totals(all, todayISO());
  view.innerHTML = `
    <h1 class="page-title">Profil</h1>
    ${state.people.length ? '' : `
    <section class="welcome-card">
      <img src="icons/cat-brown.png" alt="" width="64" height="58">
      <h2>Tko ide na kavu?</h2>
      <p>Dodajte sebe i ljude s kojima idete na kavu. Svatko dobije svoj profil, a parovi i ekipe mogu imati zajednički.</p>
    </section>`}
    <div class="sec-head">
      <h2 class="section-title">Osobe</h2>
      ${state.people.length ? `<button type="button" class="sec-add" data-add-person aria-label="Dodaj osobu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Dodaj</span></button>` : ''}
    </div>
    <div class="prof-grid">
      ${state.people.map((p) => profileCard(p.key)).join('')}
      ${state.people.length ? '' : `
      <button type="button" class="prof-card add-person" data-add-person>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
        <span>Dodaj osobu</span>
        <small>prijatelj, prijateljica, obitelj…</small>
      </button>`}
    </div>
    <div class="sec-head">
      <h2 class="section-title">Zajedno</h2>
      ${state.people.length >= 2 ? `<button type="button" class="sec-add" data-add-group aria-label="Novi zajednički profil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Novi</span></button>` : ''}
    </div>
    ${knownGroups().length ? `<div class="prof-grid">${knownGroups().map((k) => profileCard(k, true)).join('')}</div>` : `<p class="muted small groups-empty">${state.people.length < 2
      ? 'Kad dodate barem dvije osobe, ovdje možete napraviti zajednički profil.'
      : 'Još nema zajedničkih profila. Dodirnite „Novi” gore desno za par ili ekipu koja zajedno prati koliko kava popije i potroši.'}</p>`}
    <section class="cat-card all-sum">
      <h2 class="section-title">Sve skupa</h2>
      <div class="sum-grid">
        <div><span>Ovaj tjedan</span><b>${esc(fmtEur(t.week))}</b></div>
        <div><span>Ovaj mjesec</span><b>${esc(fmtEur(t.month))}</b></div>
        <div><span>Ova godina</span><b>${esc(fmtEur(t.year))}</b></div>
      </div>
      <p class="muted small">Zbroj svih profila. Dodir na profil pokazuje detalje.</p>
    </section>
    ${memoriesSection()}
    ${isDemo ? `<button type="button" class="btn link-btn block" id="demo-empty">Pregled: isprobaj praznu Kavicu (bez ikoga)</button>` : ''}`;
  $('#demo-empty')?.addEventListener('click', async () => {
    if (!(await askConfirm('Obrisati sve primjere u pregledu i krenuti od nule?', { ok: 'Kreni od nule' }))) return;
    await state.db.demoReset({ empty: true });
    await refresh();
    route();
  });
  view.querySelectorAll('[data-add-person]').forEach((b) => b.addEventListener('click', async () => {
    const p = await addPersonDialog();
    if (p) location.hash = `#/profile/${p.key}`;
  }));
  view.querySelectorAll('[data-add-group]').forEach((b) => b.addEventListener('click', async () => {
    const k = await addGroupDialog();
    if (k) location.hash = `#/profile/${k}`;
  }));
}

// ---------------------------------------------------------------------
//  Uspomene (pregled po mjesecima + PDF)
// ---------------------------------------------------------------------
const MEMORY_ORDER = () => allProfiles();

function monthOf(ym) {
  const mo = buildMonth({
    ym, places: state.places, visits: state.visits, expenses: state.expenses,
    whoKeys: MEMORY_ORDER(), whoOf, scoreOf: overallOf,
  });
  // prikaži samo osobe i ekipe koje su taj mjesec nešto imale
  mo.groups = mo.groups.filter((g) => g.count || g.spent);
  return mo;
}

function memoriesSection() {
  const sums = monthSummaries(state.visits, state.expenses);
  const keys = [...sums.keys()];
  return `
    <section class="memories">
      <h2 class="section-title">Uspomene</h2>
      ${keys.length ? `
      <ul class="spend-list short-list ${keys.length > 3 ? 'collapsed' : ''}" id="pl-months">
        ${lazyItems('pl-months', keys, (ym) => {
          const mo = sums.get(ym);
          const sub = [mo.visitCount ? visitsWord(mo.visitCount) : null, mo.placeCount ? placesWord(mo.placeCount) : null, mo.spent ? fmtEur(mo.spent) : null].filter(Boolean).join(' · ');
          return `
          <li>
            <a href="#/memory/${esc(ym)}">
              <span class="sl-icon memo" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></svg></span>
              <span class="sl-body"><b>${esc(monthLabel(ym))}</b><small>${esc(sub)}</small></span>
              <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
            </a>
          </li>`;
        })}
      </ul>
      ${moreBtn('pl-months', keys.length)}
      <p class="muted small center">Svaki mjesec možete preuzeti kao PDF.</p>`
      : `<p class="muted center pad">Kad upišete prvi posjet, ovdje će se skupljati vaši mjeseci.</p>`}
    </section>`;
}

const shortDate = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${d}. ${m}.`; };

function viewMemory(ym) {
  if (!isMonthKey(ym)) { location.hash = '#/profile'; return; }
  const mo = monthOf(ym);
  const keys = monthKeys(state.visits, state.expenses);
  const older = keys.find((k) => k < ym);
  const newer = [...keys].reverse().find((k) => k > ym);
  const ICON_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  const ICON_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const catLine = (r) => RATINGS.filter((c) => r[c.key]).map((c) => `${c.label} ${r[c.key]}`).join(' · ');

  view.innerHTML = `
    <a class="back" href="#/profile">${ICON_L}Profil</a>
    <section class="memo-hero">
      ${older ? `<a class="memo-nav" href="#/memory/${esc(older)}" aria-label="Prethodni mjesec">${ICON_L}</a>` : '<span class="memo-nav off" aria-hidden="true"></span>'}
      <div class="memo-title">
        <span>Uspomene</span>
        <h1>${esc(mo.label)}</h1>
      </div>
      ${newer ? `<a class="memo-nav" href="#/memory/${esc(newer)}" aria-label="Sljedeći mjesec">${ICON_R}</a>` : '<span class="memo-nav off" aria-hidden="true"></span>'}
    </section>

    ${mo.empty ? `<p class="muted center pad">U ovom mjesecu nema upisanih posjeta ni troškova.</p>` : `
    <div class="stat-grid">
      <div><b>${mo.visitCount}</b><span>${mo.visitCount % 10 === 1 && mo.visitCount % 100 !== 11 ? 'posjet' : 'posjeta'}</span></div>
      <div><b>${mo.placeCount}</b><span>${mo.placeCount === 1 ? 'kafić' : 'kafića'}</span></div>
      <div><b>${mo.newPlaces.length}</b><span>${mo.newPlaces.length === 1 ? 'novi kafić' : 'novih kafića'}</span></div>
      <div><b>${esc(fmtEur(mo.spent))}</b><span>potrošeno</span></div>
    </div>

    ${mo.best ? `
    <a class="memo-best" href="#/place/${esc(mo.best.place_id)}">
      <span class="mb-label">Kafić mjeseca</span>
      <b class="mb-name">${esc(mo.best.name)}</b>
      <span class="mb-meta">${esc([mo.best.city, shortDate(mo.best.date), whoShort(mo.best.who)].filter(Boolean).join(' · '))}</span>
      <b class="mb-score">${fmt(mo.best.score)}</b>
    </a>` : ''}

    ${mo.cities.length ? `
    <div class="memo-chips">
      ${mo.cities.map((c) => `<span class="tag">${esc(c.city)}${c.n > 1 ? ` <b>×${c.n}</b>` : ''}</span>`).join('')}
    </div>` : ''}

    ${mo.groups.map((g) => `
    <section class="memo-group" style="--tone: rgb(${pdfTone(g.key).join(',')})">
      <div class="mg-head">
        <h2>${esc(whoShort(g.key))}</h2>
        <span class="muted small">${esc([g.count ? visitsWord(g.count) : null, g.spent ? fmtEur(g.spent) : null].filter(Boolean).join(' · ') || '–')}</span>
      </div>
      ${g.items.length ? `
      <ul class="spend-list">
        ${g.items.map((it) => `
          <li>
            <a href="#/place/${esc(it.place_id)}">
              <span class="memo-date">${esc(shortDate(it.date))}</span>
              <span class="sl-body"><b>${esc(it.name)}</b><small>${esc([it.city, catLine(it.ratings)].filter(Boolean).join(' · '))}</small>${it.note ? `<small class="memo-note">„${esc(it.note)}“</small>` : ''}</span>
              <span class="memo-right"><b>${fmt(it.score)}</b>${it.amount ? `<small>${esc(fmtEur(it.amount))}</small>` : ''}</span>
            </a>
          </li>`).join('')}
      </ul>` : `<p class="muted small mg-empty">Ovaj mjesec bez posjeta.</p>`}
    </section>`).join('')}

    ${mo.extras.length ? `
    <section class="memo-group mg-extra">
      <div class="mg-head"><h2>Ostali troškovi</h2><span class="muted small">${esc(fmtEur(Math.round(mo.extras.reduce((a, e) => a + e.amount, 0) * 100) / 100))}</span></div>
      <ul class="spend-list">
        ${mo.extras.map((e) => `
          <li>
            <a href="#/expense/${esc(e.id)}">
              <span class="memo-date">${esc(shortDate(e.date))}</span>
              <span class="sl-body"><b>${esc(e.note || e.place || 'Trošak')}</b><small>${esc([e.note && e.place ? e.place : null, whoShort(e.who)].filter(Boolean).join(' · '))}</small></span>
              <span class="memo-right"><b>${esc(fmtEur(e.amount))}</b></span>
            </a>
          </li>`).join('')}
      </ul>
    </section>` : ''}

    <button type="button" class="btn primary block memo-pdf" id="memo-pdf">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>Preuzmi PDF
    </button>
    <p class="muted small center">${esc(mo.label)} kao PDF – za uspomenu, s popisom svih posjeta.</p>`}`;

  const btn = $('#memo-pdf');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    const label = btn.innerHTML;
    btn.textContent = 'Izrađujem PDF…';
    try {
      const { monthPdf, savePdf } = await import('./pdf.js');
      const blob = await monthPdf(monthOf(ym), {
        subtitle: joinNames(state.people.filter((p) => mo.items.some((i) => membersOf(i.who).includes(p.key))).map((p) => p.name)) || joinNames(state.people.slice(0, 2).map((p) => p.name)),
        whoName,
        groupColor: pdfTone,
        categories: RATINGS,
        fmtScore: fmt,
        fmtEur,
        shortDate,
        visitsWord,
        madeOn: fmtLong(todayISO()),
      });
      const how = await savePdf(blob, `Kavica-${ym}.pdf`);
      if (how !== 'cancelled') toast('PDF je spreman');
    } catch (err) {
      console.error(err);
      toast('PDF se nije napravio. Pokušajte opet.', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  });
}

/** Prva 3 stavke odmah; ostale se nacrtaju tek na "Prikaži sve" (brže kod puno podataka). */
const lazyRest = new Map();
function lazyItems(listId, list, render) {
  lazyRest.delete(listId);
  if (list.length > 3) lazyRest.set(listId, () => list.slice(3).map((x) => render(x).replace('<li', '<li class="more"')).join(''));
  return list.slice(0, 3).map(render).join('');
}

/** Gumb "Prikaži sve (N)" za popise koji prikazuju samo prva 3. */
function moreBtn(listId, total) {
  if (total <= 3) return '';
  return `<button type="button" class="btn ghost block show-all" data-expand="${listId}" data-total="${total}" aria-expanded="false">Prikaži sve (${total})</button>`;
}
function toggleShortList(e) {
  const btn = e.target.closest('[data-expand]');
  if (!btn) return;
  const ul = document.getElementById(btn.dataset.expand);
  if (!ul) return;
  const rest = lazyRest.get(ul.id);
  if (rest) { ul.insertAdjacentHTML('beforeend', rest()); lazyRest.delete(ul.id); }
  const open = ul.classList.toggle('collapsed') === false;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? 'Prikaži manje' : `Prikaži sve (${btn.dataset.total})`;
}

function viewProfile(key) {
  key = normWho(decodeURIComponent(key));
  if (!validWho(key)) { location.hash = '#/profile'; return; }
  const group = isGroup(key);
  // s kim ova osoba ide na kavu (ekipe u kojima je)
  const crews = group ? [] : knownGroups().filter((g) => membersOf(g).includes(key));
  const st = profileStats(key);
  const entries = st.entries;
  const today = todayISO();
  const t = st.money;
  const months = lastMonths(entries, today, 6);
  const maxMonth = Math.max(...months.map((m) => m.total), 0);
  const top = byPlace(entries);
  const avg = avgPerVisit(entries);
  const recentMoney = entries;
  const placeName = (id) => placeById(id)?.name;
  const lastVisits = st.visits;

  view.innerHTML = `
    <a class="back" href="#/profile">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Profil
    </a>
    <section class="prof-hero ${toneOf(key)}">
      <span class="prof-photo">${avatar(key, 'lg')}</span>
      <div>
        <span class="prof-label">${group ? 'Zajednički profil' : 'Profil'}</span>
        <h1>${esc(whoName(key))}</h1>
      </div>
      ${group ? `<button type="button" class="hero-edit" id="group-edit" aria-label="Uredi zajednički profil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg></button>` : `<button type="button" class="hero-edit" id="person-edit" aria-label="Uredi osobu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg></button>`}
    </section>
    ${crews.length ? `
    <div class="crew-row">
      <span class="muted small">Na kavi s:</span>
      ${crews.map((g) => `<a class="chip" href="#/profile/${esc(g)}">${avatar(keyOf(membersOf(g).filter((m) => m !== key)), 'xs')}<span>${esc(joinNames(membersOf(g).filter((m) => m !== key).map(personName)))}</span></a>`).join('')}
    </div>` : ''}
    ${group ? '' : `<p class="muted small solo-note">Ovdje su samo kave bez društva. Zajedničke su u profilima ${crews.length ? 'iznad' : 'pod Zajedno'}.</p>`}

    <div class="stat-grid">
      <div><b>${st.visitCount}</b><span>posjeta</span></div>
      <div><b>${st.placeCount}</b><span>${st.placeCount === 1 ? 'kafić' : 'kafića'}</span></div>
      <div><b>${fmt(st.avgGiven)}</b><span>prosječna ocjena</span></div>
      <div class="fav-stat">${st.favPlace
        ? `<a href="#/place/${esc(st.favPlace.id)}"><b>${esc(st.favPlace.name)}</b><span>najčešće · ${st.favCount}×</span></a>`
        : '<b>–</b><span>najčešći kafić</span>'}</div>
    </div>

    <div class="page-head sub">
      <h2 class="section-title">Novčanik</h2>
      <a class="btn primary small-btn" href="#/expense-add?who=${encodeURIComponent(key)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Trošak
      </a>
    </div>
    <section class="wallet-hero ${toneOf(key)}">
      <span class="wh-label">Danas</span>
      <b class="wh-big">${esc(fmtEur(t.day))}</b>
      <div class="wh-grid">
        <div><span>Ovaj tjedan</span><b>${esc(fmtEur(t.week))}</b></div>
        <div><span>Ovaj mjesec</span><b>${esc(fmtEur(t.month))}</b></div>
        <div><span>Ova godina</span><b>${esc(fmtEur(t.year))}</b></div>
      </div>
    </section>

    ${entries.length ? `
    <section class="cat-card">
      <h2 class="section-title">Zadnjih 6 mjeseci</h2>
      <div class="month-chart" role="img" aria-label="Potrošnja po mjesecima">
        ${months.map((m, i) => `
          <div class="mc-col ${i === months.length - 1 ? 'now' : ''}">
            <span class="mc-val">${m.total > 0 ? esc(Math.round(m.total)) + ' €' : ''}</span>
            <span class="mc-bar"><i style="height:${maxMonth ? Math.max(m.total > 0 ? 4 : 0, (m.total / maxMonth) * 100) : 0}%"></i></span>
            <span class="mc-label">${esc(m.label)}</span>
          </div>`).join('')}
      </div>
      ${avg != null ? `<p class="muted small center">Prosječno po posjetu: <b>${esc(fmtEur(avg))}</b></p>` : ''}
    </section>

    ${top.length ? `
    <section class="cat-card">
      <h2 class="section-title">Gdje najviše troši${group ? 'te' : ''}</h2>
      <ul class="top-spend short-list ${top.length > 3 ? 'collapsed' : ''}" id="pl-top">
        ${lazyItems('pl-top', top, (r) => `
          <li>
            <a href="#/place/${esc(r.place_id)}">
              <span class="ts-name"><b>${esc(placeName(r.place_id) || 'Obrisan kafić')}</b><small>${r.count} ${r.count === 1 ? 'put' : 'puta'} · prosjek ${esc(fmtEur(r.avg))}</small></span>
              <b class="ts-total">${esc(fmtEur(r.total))}</b>
            </a>
          </li>`)}
      </ul>
      ${moreBtn('pl-top', top.length)}
    </section>` : ''}

    <h2 class="section-title">Zadnji troškovi</h2>
    <ul class="spend-list short-list ${recentMoney.length > 3 ? 'collapsed' : ''}" id="pl-money">
      ${lazyItems('pl-money', recentMoney, (e) => `
        <li>
          <a href="${e.kind === 'visit' ? `#/visit/${esc(e.id)}` : `#/expense/${esc(e.id)}`}">
            <span class="sl-icon ${e.kind}" aria-hidden="true">${e.kind === 'visit'
              ? '<svg viewBox="0 0 24 24"><path d="M4 9h12v4.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 13.5V9z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/></svg>'
              : '<svg viewBox="0 0 24 24"><path d="M5 7h14v12H5z"/><path d="M5 7l2-3h10l2 3M9 11h6"/></svg>'}</span>
            <span class="sl-body">
              <b>${esc(e.kind === 'visit' ? (placeName(e.place_id) || 'Posjet') : (e.note || placeName(e.place_id) || 'Trošak'))}</b>
              <small>${esc(relDate(e.date))}${e.kind === 'visit' ? ' · posjet' : (e.note && placeName(e.place_id) ? ' · ' + placeName(e.place_id) : '')}</small>
            </span>
            <b class="sl-amount">${esc(fmtEur(e.amount))}</b>
          </a>
        </li>`)}
    </ul>
    ${moreBtn('pl-money', recentMoney.length)}` : `<p class="muted center pad">Još nema troškova na ovom profilu.</p>`}

    ${lastVisits.length ? `
    <h2 class="section-title">Zadnji posjeti</h2>
    <ul class="spend-list short-list ${lastVisits.length > 3 ? 'collapsed' : ''}" id="pl-visits">
      ${lazyItems('pl-visits', lastVisits, (v) => `
        <li>
          <a href="#/place/${esc(v.place_id)}">
            <span class="sl-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z"/></svg></span>
            <span class="sl-body"><b>${esc(placeName(v.place_id) || 'Kafić')}</b><small>${esc(relDate(v.visit_date))}</small></span>
            <b class="sl-amount">${fmt(overallOf(v))}</b>
          </a>
        </li>`)}
    </ul>
    ${moreBtn('pl-visits', lastVisits.length)}` : ''}`;

  $('#person-edit')?.addEventListener('click', async () => {
    const p = personBy(key);
    const used = state.visits.some((v) => membersOf(whoOf(v)).includes(key)) || state.expenses.some((e) => membersOf(whoOf(e)).includes(key));
    const inGroup = state.groups.some((g) => membersOf(g.key).includes(key));
    const res = await personDialog(p, {
      canDelete: !used && !inGroup,
      whyNot: used ? 'Osoba s posjetima ili troškovima ne može se obrisati.' : 'Osoba je u zajedničkom profilu, prvo obrišite taj profil.',
    });
    if (!res) return;
    try {
      if (res.delete) {
        if (!(await askConfirm(`Obrisati osobu ${p.name}?`, { ok: 'Obriši', danger: true }))) return;
        await state.db.deletePerson(key);
        await refresh();
        toast('Obrisano');
        location.hash = '#/profile';
        return;
      }
      await state.db.updatePerson(key, res);
      await refresh();
      toast('Spremljeno');
      route({ keepScroll: true });
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#group-edit')?.addEventListener('click', async () => {
    const res = await groupDialog(key);
    if (res === null) return;
    if (res === '') { location.hash = '#/profile'; return; }
    if (res !== key) location.hash = `#/profile/${res}`;
    else route({ keepScroll: true });
  });
}

function viewExpenseForm({ expenseId, placeId, who }) {
  const editing = expenseId ? state.expenses.find((x) => x.id === expenseId) : null;
  if (expenseId && !editing) {
    view.innerHTML = `<div class="empty"><p>Taj trošak više ne postoji.</p><a class="btn primary" href="#/profile">Natrag</a></div>`;
    return;
  }
  let date = editing?.spent_on || todayISO();
  const preset = placeById(editing?.place_id || placeId || '');
  const startWho = editing ? whoOf(editing) : validWho(normWho(who)) && who ? normWho(who) : defaultWho();
  const backTo = `#/profile/${startWho}`;

  view.innerHTML = `
    ${formHeader(editing ? 'Uredi trošak' : 'Novi trošak', backTo)}
    <form id="ef" class="form" novalidate>
      <span class="label-text">Tko je potrošio?</span>
      ${whoPicker(startWho, 'e-who')}
      <label for="e-amount">Iznos</label>
      <div class="money-input big">
        <input id="e-amount" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(amountInputValue(editing?.amount))}" required>
        <span aria-hidden="true">€</span>
      </div>
      <label for="e-note">Što je bilo</label>
      <input id="e-note" autocomplete="off" autocapitalize="sentences" maxlength="80" placeholder="Npr. kava za van" value="${esc(editing?.note || '')}">
      <label for="e-place">Kafić <span class="opt">neobavezno</span></label>
      <select id="e-place">
        <option value="">Bez kafića</option>
        ${[...state.places].sort((a, b) => a.name.localeCompare(b.name, 'hr')).map((p) => `<option value="${esc(p.id)}" ${preset?.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.city ? ' – ' + esc(p.city) : ''}</option>`).join('')}
      </select>
      <span class="label-text">Datum</span>
      <button type="button" class="date-field" id="e-date">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
        <span id="e-date-text"></span>
      </button>
      <p class="hint-line">Za posjete iznos upisujete u obrascu posjeta. Ovdje idu troškovi bez posjeta, npr. kava za van.</p>
      <p class="form-error" id="e-error" role="alert"></p>
      ${editing ? '<button class="btn ghost danger block" type="button" id="e-del">Obriši trošak</button>' : ''}
      <div class="save-bar">
        <button class="btn primary block" type="submit">Spremi</button>
      </div>
    </form>`;

  const getWho = bindWhoPicker($('#ef'), 'e-who', startWho);
  bindMoneyField($('#e-amount'));
  const paintDate = () => {
    const rel = relDate(date);
    $('#e-date-text').innerHTML = `${esc(fmtLong(date))}${rel === 'danas' || rel === 'jučer' ? ` <small>${rel}</small>` : ''}`;
  };
  paintDate();
  $('#e-date').addEventListener('click', () => openCalendar({ value: date, onPick: (iso) => { date = iso; paintDate(); } }));

  $('#ef').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#e-error');
    const amount = parseAmount($('#e-amount').value);
    if (amount == null || amount <= 0) { err.textContent = 'Upišite iznos, npr. 3,20'; $('#e-amount').focus(); return; }
    if (Number.isNaN(amount)) { err.textContent = 'Iznos upišite kao broj, npr. 3,20'; $('#e-amount').focus(); return; }
    if (!getWho()) { err.textContent = 'Odaberite tko je potrošio.'; return; }
    const data = { amount, spent_on: date, note: $('#e-note').value.trim(), place_id: $('#e-place').value || null, who: getWho() };
    try {
      if (editing) await state.db.updateExpense(editing.id, data);
      else await state.db.createExpense(data);
      await refresh();
      toast('Spremljeno');
      location.hash = `#/profile/${data.who}`;
    } catch (ex) {
      err.textContent = ex.message;
    }
  });

  $('#e-del')?.addEventListener('click', async () => {
    if (!(await askConfirm(`Obrisati trošak od ${fmtEur(editing.amount)}?`, { ok: 'Obriši', danger: true }))) return;
    try {
      await state.db.deleteExpense(editing.id);
      await refresh();
      toast('Trošak je obrisan');
      location.hash = backTo;
    } catch (ex) {
      toast(ex.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------
//  Pokretanje i sinkronizacija
// ---------------------------------------------------------------------
const liveRefresh = debounce(async () => {
  try {
    await refresh();
    // ne prekidaj unos ni otvoreni filter/kalendar
    if (!isEditing() && !$('.dialog-backdrop')) route({ keepScroll: true });
  } catch (err) {
    if (err.authExpired) relock();
    // inače tiho: sljedeći pokušaj za 30 s ili kad se aplikacija ponovno otvori
  }
}, 400);

/** Prijava je istekla -> natrag na lozinku. */
async function relock() {
  state.unsubscribe?.();
  state.unsubscribe = null;
  try { await state.db.lock(); } catch { /* ništa */ }
  closeOverlays();
  showLock('Prijava je istekla. Upiši lozinku ponovno.');
}

async function start() {
  document.body.classList.remove('locked');
  $('#demo-banner').hidden = !isDemo;
  try {
    await refresh();
  } catch (err) {
    console.error(err);
    if (err.authExpired) return relock();
    view.innerHTML = `<div class="empty">
      <h2>Podaci se ne mogu učitati</h2>
      <p class="muted">${esc(err.message)}</p>
      <button type="button" class="btn primary" id="retry">Pokušaj ponovno</button>
    </div>`;
    $('#retry').addEventListener('click', () => start());
    return;
  }
  state.unsubscribe?.();
  state.unsubscribe = state.db.subscribe(liveRefresh);
  route();
}

async function boot() {
  document.title = APP_NAME;

  // "Prikaži sve" na skraćenim popisima (profil)
  view.addEventListener('click', toggleShortList);

  // srce (favorit) bilo gdje u aplikaciji
  view.addEventListener('click', (e) => {
    const fav = e.target.closest('.fav[data-fav]');
    if (!fav) return;
    e.preventDefault();
    e.stopPropagation();
    toggleFavorite(fav.dataset.fav);
  });

  try {
    state.db = await createDb();
  } catch (err) {
    view.innerHTML = `<div class="empty"><h2>Pokretanje nije uspjelo</h2><p class="muted">${esc(err.message)}</p></div>`;
    return;
  }

  window.addEventListener('hashchange', () => {
    if (!document.body.classList.contains('locked')) route();
  });

  // kad se vratiš u aplikaciju, povuci svježe podatke
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !document.body.classList.contains('locked')) liveRefresh();
  });

  if (!(await state.db.isUnlocked())) return showLock();
  await start();
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
