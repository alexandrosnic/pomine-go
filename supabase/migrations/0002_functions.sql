-- Nearby, ranking and scoring ------------------------------------------
-- Read functions are security definer so they can aggregate ratings (which callers
-- cannot select); each applies the hidden filters itself. Every function revokes the
-- default execute grants (public, anon, authenticated) and grants only the roles it needs.

-- Quality of a piece: pseudo-count of five 3.0 ratings plus weighted stars.
-- On-site ratings weigh 2. House-account pieces are fixed at 3.0. Hidden pieces are absent.
create view public.piece_stats as
select
  p.id as piece_id,
  case
    when pr.is_house then 3.0
    else (5 * 3.0 + coalesce(sum(case when r.on_site then 2 else 1 end * r.stars) filter (where r.user_id is not null), 0))
         / (5 + coalesce(sum(case when r.on_site then 2 else 1 end) filter (where r.user_id is not null), 0))
  end::numeric as quality,
  count(r.user_id)::int as rating_count
from public.pieces p
join public.profiles pr on pr.id = p.author_id
left join public.ratings r on r.piece_id = p.id
where not p.hidden
group by p.id, pr.is_house;

revoke all on public.piece_stats from public, anon, authenticated;
grant select on public.piece_stats to anon, authenticated;

create function public.places_nearby(p_lat float8, p_lng float8, p_radius_m int default 300)
returns table (id uuid, names jsonb, lat float8, lng float8, radius_m int, source text,
               distance_m float8, piece_count int)
language sql stable security definer set search_path = ''
as $$
  with here as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g
  )
  select pl.id, pl.names,
         extensions.st_y(pl.location::extensions.geometry), extensions.st_x(pl.location::extensions.geometry),
         pl.radius_m, pl.source,
         extensions.st_distance(pl.location, here.g),
         (select count(*)::int from public.pieces pc where pc.place_id = pl.id and not pc.hidden)
  from public.places pl, here
  where not pl.hidden and extensions.st_dwithin(pl.location, here.g, p_radius_m)
  order by 7, pl.id;
$$;

create function public.places_in_bounds(p_west float8, p_south float8, p_east float8, p_north float8)
returns table (id uuid, names jsonb, lat float8, lng float8, radius_m int, source text, piece_count int)
language sql stable security definer set search_path = ''
as $$
  select pl.id, pl.names,
         extensions.st_y(pl.location::extensions.geometry), extensions.st_x(pl.location::extensions.geometry),
         pl.radius_m, pl.source,
         (select count(*)::int from public.pieces pc where pc.place_id = pl.id and not pc.hidden)
  from public.places pl
  where not pl.hidden
    and extensions.st_intersects(
      pl.location,
      extensions.st_makeenvelope(p_west, p_south, p_east, p_north, 4326)::extensions.geography)
  order by pl.id
  limit 500;
$$;

create function public.pieces_for_place(p_place_id uuid, p_lang text)
returns table (id uuid, author_handle text, is_house boolean, text text, is_translation boolean,
               audio_path text, original_lang text, quality numeric, rating_count int,
               attribution_url text)
language sql stable security definer set search_path = ''
as $$
  select pc.id, pr.handle, pr.is_house,
         coalesce(rd.text, pc.original_text),
         coalesce(rd.is_translation, false),
         case when pc.own_audio_path is not null and p_lang = pc.original_lang then pc.own_audio_path
              else rd.audio_path end,
         pc.original_lang, st.quality, st.rating_count, pc.attribution_url
  from public.pieces pc
  join public.places pl on pl.id = pc.place_id and not pl.hidden
  join public.profiles pr on pr.id = pc.author_id
  join public.piece_stats st on st.piece_id = pc.id
  left join public.piece_renditions rd on rd.piece_id = pc.id and rd.lang = p_lang
  where pc.place_id = p_place_id and not pc.hidden
  order by st.quality desc, pr.is_house desc, pc.created_at desc;
$$;

-- Score: 100 x sum over the author's visible pieces of max(0, quality - 3.0).
-- A city slug limits it to pieces whose place lies inside that city's boundary.
create function public.contributor_scores(p_city_slug text default null)
returns table (user_id uuid, handle text, score int, piece_count int, places_covered int)
language sql stable security definer set search_path = ''
as $$
  select pr.id, pr.handle,
         round(100 * sum(greatest(0, st.quality - 3.0)))::int,
         count(*)::int,
         count(distinct pc.place_id)::int
  from public.pieces pc
  join public.profiles pr on pr.id = pc.author_id and not pr.is_house
  join public.piece_stats st on st.piece_id = pc.id
  join public.places pl on pl.id = pc.place_id
  where not pc.hidden
    and (p_city_slug is null or exists (
      select 1 from public.cities c
      where c.slug = p_city_slug and extensions.st_covers(c.boundary, pl.location)))
  group by pr.id, pr.handle
  order by 3 desc, pr.id;
$$;

-- On site: accuracy no worse than 75 m and the fix within the place's own radius.
create function public.rate_piece(
  p_piece_id uuid, p_stars int,
  p_lat float8 default null, p_lng float8 default null, p_accuracy_m float8 default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_place extensions.geography;
  v_radius int;
  v_on_site boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'invalid_stars';
  end if;
  select pc.author_id, pl.location, pl.radius_m into v_author, v_place, v_radius
  from public.pieces pc join public.places pl on pl.id = pc.place_id
  where pc.id = p_piece_id and not pc.hidden;
  if not found then
    raise exception 'not_found';
  end if;
  if v_author = v_uid then
    raise exception 'own_piece';
  end if;
  v_on_site := p_lat is not null and p_lng is not null and p_accuracy_m is not null
    and p_accuracy_m <= 75
    and extensions.st_dwithin(
      v_place,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
      v_radius);
  insert into public.ratings (piece_id, user_id, stars, on_site)
  values (p_piece_id, v_uid, p_stars, v_on_site)
  on conflict (piece_id, user_id)
  do update set stars = excluded.stars, on_site = excluded.on_site, updated_at = now();
end;
$$;

create function public.record_visit(p_place_id uuid, p_lat float8, p_lng float8, p_accuracy_m float8)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ok boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select p_lat is not null and p_lng is not null and p_accuracy_m is not null
    and p_accuracy_m <= 75
    and extensions.st_dwithin(
      pl.location,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
      pl.radius_m)
  into v_ok
  from public.places pl
  where pl.id = p_place_id and not pl.hidden;
  if not coalesce(v_ok, false) then
    return false;
  end if;
  insert into public.visits (user_id, place_id) values (v_uid, p_place_id)
  on conflict (user_id, place_id) do nothing;
  return true;
end;
$$;

create function public.my_profile()
returns table (id uuid, handle text, is_admin boolean, accepted_terms_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.handle, p.is_admin, p.accepted_terms_at
  from public.profiles p
  where p.id = auth.uid();
$$;

-- Privileges -------------------------------------------------------------

revoke all on function public.places_nearby(float8, float8, int) from public, anon, authenticated;
revoke all on function public.places_in_bounds(float8, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.pieces_for_place(uuid, text) from public, anon, authenticated;
revoke all on function public.contributor_scores(text) from public, anon, authenticated;
revoke all on function public.rate_piece(uuid, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.record_visit(uuid, float8, float8, float8) from public, anon, authenticated;

grant execute on function public.places_nearby(float8, float8, int) to anon, authenticated;
grant execute on function public.places_in_bounds(float8, float8, float8, float8) to anon, authenticated;
grant execute on function public.pieces_for_place(uuid, text) to anon, authenticated;
grant execute on function public.contributor_scores(text) to anon, authenticated;
grant execute on function public.rate_piece(uuid, int, float8, float8, float8) to authenticated;
grant execute on function public.record_visit(uuid, float8, float8, float8) to authenticated;
revoke all on function public.my_profile() from public, anon, authenticated;
grant execute on function public.my_profile() to authenticated;
