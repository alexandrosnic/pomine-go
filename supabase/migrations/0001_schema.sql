create extension if not exists postgis with schema extensions;

-- Tables ---------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text unique,
  is_admin boolean not null default false,
  is_house boolean not null default false,
  accepted_terms_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name jsonb not null,
  boundary extensions.geography(Polygon, 4326) not null
);

create table public.places (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('osm', 'wikidata', 'user')),
  source_ref text,
  names jsonb not null,
  location extensions.geography(Point, 4326) not null,
  radius_m int not null default 100,
  wikipedia_url text,
  created_by uuid references public.profiles on delete set null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index places_source_ref_key on public.places (source, source_ref) where source_ref is not null;
create index places_location_idx on public.places using gist (location);

create table public.pieces (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places on delete cascade,
  author_id uuid not null references public.profiles on delete cascade,
  original_lang text not null,
  original_text text not null,
  own_audio_path text,
  attribution_url text,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.piece_renditions (
  piece_id uuid not null references public.pieces on delete cascade,
  lang text not null check (lang in ('el', 'en', 'tr')),
  text text not null,
  audio_path text,
  is_translation boolean not null default false,
  primary key (piece_id, lang)
);

create table public.ratings (
  piece_id uuid not null references public.pieces on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  stars int not null check (stars between 1 and 5),
  on_site boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (piece_id, user_id)
);

create table public.visits (
  user_id uuid not null references public.profiles on delete cascade,
  place_id uuid not null references public.places on delete cascade,
  visited_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles on delete cascade,
  target_type text not null check (target_type in ('piece', 'place')),
  target_id uuid not null,
  reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- Profile row for every new auth user ----------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Admin check (security definer so policies on profiles do not recurse) -

create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Privileges: start from nothing, grant only what the rules need --------

revoke all on all tables in schema public from anon, authenticated;

grant select (id, handle, is_house) on public.profiles to anon, authenticated;
grant update (handle, accepted_terms_at) on public.profiles to authenticated;

grant select on public.cities to anon, authenticated;

grant select on public.places to anon, authenticated;
grant insert (source, source_ref, names, location, radius_m, wikipedia_url, created_by) on public.places to authenticated;
grant update (hidden) on public.places to authenticated;

grant select on public.pieces to anon, authenticated;
grant delete on public.pieces to authenticated;
grant update (hidden) on public.pieces to authenticated;

grant select on public.piece_renditions to anon, authenticated;

grant select on public.ratings to anon, authenticated;
grant select on public.visits to anon, authenticated;

grant select, update on public.reports to anon, authenticated;
grant insert (reporter_id, target_type, target_id, reason) on public.reports to authenticated;

-- Row level security ----------------------------------------------------

alter table public.profiles enable row level security;
alter table public.cities enable row level security;
alter table public.places enable row level security;
alter table public.pieces enable row level security;
alter table public.piece_renditions enable row level security;
alter table public.ratings enable row level security;
alter table public.visits enable row level security;
alter table public.reports enable row level security;

create policy profiles_select on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy cities_select on public.cities for select using (true);

create policy places_select on public.places for select using (not hidden or public.is_admin());
create policy places_insert on public.places for insert to authenticated
  with check (source = 'user' and created_by = auth.uid());
create policy places_admin_update on public.places for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy pieces_select on public.pieces for select using (not hidden or public.is_admin());
create policy pieces_delete_own on public.pieces for delete to authenticated using (author_id = auth.uid());
create policy pieces_admin_update on public.pieces for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- the subquery runs under the pieces policy, so renditions follow their piece
create policy renditions_select on public.piece_renditions for select
  using (exists (select 1 from public.pieces p where p.id = piece_id));

create policy ratings_select_own on public.ratings for select using (user_id = auth.uid());
create policy visits_select_own on public.visits for select using (user_id = auth.uid());

create policy reports_insert_own on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());
create policy reports_admin_select on public.reports for select using (public.is_admin());
create policy reports_admin_update on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Audio bucket (public read; writes only through the service role) -------

insert into storage.buckets (id, name, public) values ('audio', 'audio', true)
on conflict (id) do nothing;
