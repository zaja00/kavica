-- =====================================================================
--  KAVICA – baza za Supabase (Postgres)
--
--  Kako se koristi: Supabase -> SQL Editor -> New query -> zalijepi
--  CIJELU ovu datoteku -> Run.
--  Sigurno je pokrenuti je i više puta (ništa se ne briše).
--  Verzija 2: + iznos i "tko je bio" uz posjet, lista želja, troškovi.
--  Verzija 3: osobe i zajednički profili dodaju se u aplikaciji (ništa
--  fiksno). Postojeći podaci ostaju; ništa se ne briše.
--  Verzija 4: komentar uz posjet.
-- =====================================================================


-- ---------------------------------------------------------------------
--  1) KAFIĆI
-- ---------------------------------------------------------------------
create table if not exists public.places (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now()
);

-- stupci (dodaju se i ako tablica već postoji iz neke starije verzije)
alter table public.places add column if not exists city       text;
alter table public.places add column if not exists address    text;
alter table public.places add column if not exists maps_url   text;
alter table public.places add column if not exists lat        double precision;
alter table public.places add column if not exists lng        double precision;
alter table public.places add column if not exists tags       text[] not null default '{}';
alter table public.places add column if not exists favorite   boolean not null default false;
alter table public.places add column if not exists updated_at timestamptz not null default now();

-- provjere ispravnosti podataka
alter table public.places drop constraint if exists places_name_len;
alter table public.places add  constraint places_name_len    check (char_length(name) between 1 and 120);
alter table public.places drop constraint if exists places_city_len;
alter table public.places add  constraint places_city_len    check (city is null or char_length(city) <= 80);
alter table public.places drop constraint if exists places_address_len;
alter table public.places add  constraint places_address_len check (address is null or char_length(address) <= 200);
alter table public.places drop constraint if exists places_maps_url_ok;
alter table public.places add  constraint places_maps_url_ok check (maps_url is null or (char_length(maps_url) <= 500 and maps_url ~* '^https?://'));
alter table public.places drop constraint if exists places_lat_ok;
alter table public.places add  constraint places_lat_ok      check (lat is null or lat between -90 and 90);
alter table public.places drop constraint if exists places_lng_ok;
alter table public.places add  constraint places_lng_ok      check (lng is null or lng between -180 and 180);
alter table public.places drop constraint if exists places_latlng_pair;
alter table public.places add  constraint places_latlng_pair check ((lat is null) = (lng is null));


-- ---------------------------------------------------------------------
--  2) POSJETI (jedan posjet = jedna zajednička ocjena)
--     ratings je npr. {"kava":5,"ambijent":4}, pa se kategorije mogu
--     mijenjati u js/config.js bez diranja baze.
-- ---------------------------------------------------------------------
create table if not exists public.visits (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.places(id) on delete cascade,
  visit_date date not null default current_date,
  ratings    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.visits add column if not exists updated_at timestamptz not null default now();

-- ocjene moraju biti cijeli brojevi od 1 do 5
create or replace function public.kavica_valid_ratings(r jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(r) = 'object'
     and coalesce(bool_and(
           jsonb_typeof(e.value) = 'number'
           and (e.value #>> '{}')::numeric between 1 and 5
           and (e.value #>> '{}')::numeric % 1 = 0
         ), true)
  from jsonb_each(case when jsonb_typeof(r) = 'object' then r else '{}'::jsonb end) as e;
$$;

alter table public.visits drop constraint if exists visits_ratings_ok;
alter table public.visits add  constraint visits_ratings_ok check (public.kavica_valid_ratings(ratings));

-- verzija 2: koliko ste potrošili i tko je bio (postojeći posjeti = "zajedno")
alter table public.visits add column if not exists amount numeric(9,2);
alter table public.visits add column if not exists who    text not null default 'zajedno';
alter table public.visits drop constraint if exists visits_amount_ok;
alter table public.visits add  constraint visits_amount_ok check (amount is null or amount between 0 and 1000000);
alter table public.visits drop constraint if exists visits_who_ok;
alter table public.visits add  constraint visits_who_ok    check (who ~ '^[a-z]{1,20}(\+[a-z]{1,20})*$');

-- verzija 4: komentar uz posjet (neobavezan; postojeći posjeti ga nemaju)
alter table public.visits add column if not exists note text;
alter table public.visits drop constraint if exists visits_note_len;
alter table public.visits add  constraint visits_note_len check (note is null or char_length(note) <= 500);

create index if not exists visits_place_idx on public.visits (place_id);
create index if not exists visits_date_idx  on public.visits (visit_date desc);


-- ---------------------------------------------------------------------
--  2b) LISTA ŽELJA (kafići koje želite posjetiti; position 1 = prvi)
-- ---------------------------------------------------------------------
create table if not exists public.wishes (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  city       text,
  note       text,
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wishes drop constraint if exists wishes_name_len;
alter table public.wishes add  constraint wishes_name_len check (char_length(name) between 1 and 120);
alter table public.wishes drop constraint if exists wishes_city_len;
alter table public.wishes add  constraint wishes_city_len check (city is null or char_length(city) <= 80);
alter table public.wishes drop constraint if exists wishes_note_len;
alter table public.wishes add  constraint wishes_note_len check (note is null or char_length(note) <= 300);
create index if not exists wishes_position_idx on public.wishes (position);


-- ---------------------------------------------------------------------
--  2c) TROŠKOVI bez posjeta (npr. kava za van). Ako se kafić obriše,
--      trošak ostaje, samo više nije vezan uz kafić.
-- ---------------------------------------------------------------------
create table if not exists public.expenses (
  id         uuid primary key default gen_random_uuid(),
  spent_on   date not null default current_date,
  amount     numeric(9,2) not null,
  note       text,
  place_id   uuid references public.places(id) on delete set null,
  who        text not null default 'zajedno',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.expenses drop constraint if exists expenses_amount_ok;
alter table public.expenses add  constraint expenses_amount_ok check (amount > 0 and amount <= 1000000);
alter table public.expenses drop constraint if exists expenses_note_len;
alter table public.expenses add  constraint expenses_note_len  check (note is null or char_length(note) <= 200);
alter table public.expenses drop constraint if exists expenses_who_ok;
alter table public.expenses add  constraint expenses_who_ok    check (who ~ '^[a-z]{1,20}(\+[a-z]{1,20})*$');
create index if not exists expenses_date_idx  on public.expenses (spent_on desc);
create index if not exists expenses_place_idx on public.expenses (place_id);


-- ---------------------------------------------------------------------
--  2d) OSOBE (Žaja, Marijana, …) – dodaju se u aplikaciji
--      key = kratki ključ iz imena (npr. 'zaja'), ne mijenja se.
-- ---------------------------------------------------------------------
create table if not exists public.people (
  key        text primary key,
  name       text not null,
  color      smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.people drop constraint if exists people_key_ok;
alter table public.people add  constraint people_key_ok   check (key ~ '^[a-z]{1,20}$');
alter table public.people drop constraint if exists people_name_len;
alter table public.people add  constraint people_name_len check (char_length(name) between 1 and 40);
alter table public.people drop constraint if exists people_color_ok;
alter table public.people add  constraint people_color_ok check (color between 0 and 5);


-- ---------------------------------------------------------------------
--  2e) ZAJEDNIČKI PROFILI – napravite ih u aplikaciji
--      key = osobe abecedno spojene s +, npr. 'marijana+zaja'
-- ---------------------------------------------------------------------
create table if not exists public.groups (
  key        text primary key,
  name       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.groups drop constraint if exists groups_key_ok;
alter table public.groups add  constraint groups_key_ok   check (key ~ '^[a-z]{1,20}(\+[a-z]{1,20})+$');
alter table public.groups drop constraint if exists groups_name_len;
alter table public.groups add  constraint groups_name_len check (name is null or char_length(name) between 1 and 40);

-- "tko je bio" više nema zadanu vrijednost: aplikacija uvijek šalje osobu ili profil
alter table public.visits   alter column who drop default;
alter table public.expenses alter column who drop default;

-- Stari zapis 'zajedno' iz verzije 2 (samo ako takvih redova ima):
-- napravi osobe Žaja i Marijana i njihov zajednički profil, pa ga poveži.
do $$
begin
  if exists (select 1 from public.visits where who in ('zajedno', 'zaja', 'marijana'))
     or exists (select 1 from public.expenses where who in ('zajedno', 'zaja', 'marijana')) then
    insert into public.people (key, name, color) values ('zaja', 'Žaja', 0), ('marijana', 'Marijana', 1)
      on conflict (key) do nothing;
    if exists (select 1 from public.visits where who = 'zajedno') or exists (select 1 from public.expenses where who = 'zajedno') then
      insert into public.groups (key, name) values ('marijana+zaja', null) on conflict (key) do nothing;
      update public.visits   set who = 'marijana+zaja' where who = 'zajedno';
      update public.expenses set who = 'marijana+zaja' where who = 'zajedno';
    end if;
  end if;
end;
$$;

-- Zaštita podataka: osoba koja ima posjete, troškove ili je u zajedničkom
-- profilu ne može se obrisati; ni zajednički profil koji ima posjete/troškove.
create or replace function public.kavica_guard_person_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pat text := '(^|\+)' || old.key || '(\+|$)';
begin
  if exists (select 1 from public.visits where who ~ pat)
     or exists (select 1 from public.expenses where who ~ pat) then
    raise exception 'Osoba ima posjete ili troškove i ne može se obrisati.';
  end if;
  if exists (select 1 from public.groups where key ~ pat) then
    raise exception 'Osoba je u zajedničkom profilu. Prvo obrišite taj profil.';
  end if;
  return old;
end;
$$;
drop trigger if exists people_guard_delete on public.people;
create trigger people_guard_delete before delete on public.people
  for each row execute function public.kavica_guard_person_delete();

create or replace function public.kavica_guard_group_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.visits where who = old.key)
     or exists (select 1 from public.expenses where who = old.key) then
    raise exception 'Zajednički profil ima posjete ili troškove i ne može se obrisati.';
  end if;
  return old;
end;
$$;
drop trigger if exists groups_guard_delete on public.groups;
create trigger groups_guard_delete before delete on public.groups
  for each row execute function public.kavica_guard_group_delete();

-- Promjena osoba u zajedničkom profilu: posjeti i troškovi idu s profilom
-- (sve u jednom koraku, pa se ništa ne može izgubiti napola).
create or replace function public.kavica_group_update(old_key text, new_key text, new_name text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.groups where key = old_key) then
    raise exception 'Zajednički profil ne postoji.';
  end if;
  if new_key = old_key then
    update public.groups set name = new_name where key = old_key;
    return;
  end if;
  if exists (select 1 from public.groups where key = new_key) then
    raise exception 'Taj zajednički profil već postoji.';
  end if;
  insert into public.groups (key, name, created_at)
    select new_key, new_name, created_at from public.groups where key = old_key;
  update public.visits   set who = new_key where who = old_key;
  update public.expenses set who = new_key where who = old_key;
  delete from public.groups where key = old_key;
end;
$$;
revoke execute on function public.kavica_group_update(text, text, text) from public, anon;
grant  execute on function public.kavica_group_update(text, text, text) to authenticated;
revoke execute on function public.kavica_guard_person_delete() from public, anon, authenticated;
revoke execute on function public.kavica_guard_group_delete() from public, anon, authenticated;


-- ---------------------------------------------------------------------
--  3) updated_at se sam osvježi kod svake promjene
-- ---------------------------------------------------------------------
create or replace function public.kavica_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists places_touch on public.places;
create trigger places_touch before update on public.places
  for each row execute function public.kavica_touch();

drop trigger if exists visits_touch on public.visits;
create trigger visits_touch before update on public.visits
  for each row execute function public.kavica_touch();

drop trigger if exists wishes_touch on public.wishes;
create trigger wishes_touch before update on public.wishes
  for each row execute function public.kavica_touch();

drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses
  for each row execute function public.kavica_touch();

drop trigger if exists people_touch on public.people;
create trigger people_touch before update on public.people
  for each row execute function public.kavica_touch();

drop trigger if exists groups_touch on public.groups;
create trigger groups_touch before update on public.groups
  for each row execute function public.kavica_touch();


-- ---------------------------------------------------------------------
--  4) SIGURNOST
--     Bez prijave se ne vidi i ne može mijenjati NIŠTA.
--     Prijavljeni (vaš zajednički račun) smije sve.
-- ---------------------------------------------------------------------
alter table public.places   enable row level security;
alter table public.visits   enable row level security;
alter table public.wishes   enable row level security;
alter table public.expenses enable row level security;
alter table public.people   enable row level security;
alter table public.groups   enable row level security;

revoke all on public.places   from anon;
revoke all on public.visits   from anon;
revoke all on public.wishes   from anon;
revoke all on public.expenses from anon;
revoke all on public.people   from anon;
revoke all on public.groups   from anon;
grant select, insert, update, delete on public.places   to authenticated;
grant select, insert, update, delete on public.visits   to authenticated;
grant select, insert, update, delete on public.wishes   to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.people   to authenticated;
grant select, insert, update, delete on public.groups   to authenticated;

drop policy if exists "kavica: prijavljeni sve" on public.places;
create policy "kavica: prijavljeni sve" on public.places
  for all to authenticated using (true) with check (true);

drop policy if exists "kavica: prijavljeni sve" on public.visits;
create policy "kavica: prijavljeni sve" on public.visits
  for all to authenticated using (true) with check (true);

drop policy if exists "kavica: prijavljeni sve" on public.wishes;
create policy "kavica: prijavljeni sve" on public.wishes
  for all to authenticated using (true) with check (true);

drop policy if exists "kavica: prijavljeni sve" on public.expenses;
create policy "kavica: prijavljeni sve" on public.expenses
  for all to authenticated using (true) with check (true);

drop policy if exists "kavica: prijavljeni sve" on public.people;
create policy "kavica: prijavljeni sve" on public.people
  for all to authenticated using (true) with check (true);

drop policy if exists "kavica: prijavljeni sve" on public.groups;
create policy "kavica: prijavljeni sve" on public.groups
  for all to authenticated using (true) with check (true);


-- ---------------------------------------------------------------------
--  5) SAMO JEDAN RAČUN
--     Baza ne dopušta drugi račun, čak i ako netko slučajno ostavi
--     uključenu registraciju. (Lozinku računa mijenjaš u Supabaseu.)
-- ---------------------------------------------------------------------
create or replace function public.kavica_only_one_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users where id <> new.id) then
    raise exception 'Kavica dopušta samo jedan zajednički račun.';
  end if;
  return new;
end;
$$;

-- funkciju smije koristiti samo baza (okidač), ne i netko izvana
revoke execute on function public.kavica_only_one_user() from public, anon, authenticated;

drop trigger if exists kavica_only_one_user on auth.users;
create trigger kavica_only_one_user before insert on auth.users
  for each row execute function public.kavica_only_one_user();


-- ---------------------------------------------------------------------
--  6) SINKRONIZACIJA UŽIVO (Realtime)
--     Kad jedno od vas spremi promjenu, drugome se pojavi odmah.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['places', 'visits', 'wishes', 'expenses', 'people', 'groups'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;


-- ---------------------------------------------------------------------
--  Gotovo. Provjera: ova naredba treba vratiti 6 tablica:
--  expenses, groups, people, places, visits, wishes.
-- ---------------------------------------------------------------------
select tablename as "tablice za sinkronizaciju"
from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public'
order by tablename;
