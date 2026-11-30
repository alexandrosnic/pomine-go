-- A hidden place hides its pieces ----------------------------------------
-- Everything that shows or counts pieces now requires the piece's place to be non-hidden
-- (admins still see everything through row-level security).

-- piece_stats: pieces at hidden places are absent (no score, no quality).
create or replace view public.piece_stats as
select
  p.id as piece_id,
  case
    when pr.is_house then 3.0
    else (5 * 3.0 + coalesce(sum(case when r.on_site then 2 else 1 end * r.stars) filter (where r.user_id is not null), 0))
         / (5 + coalesce(sum(case when r.on_site then 2 else 1 end) filter (where r.user_id is not null), 0))
  end::numeric as quality,
  count(r.user_id)::int as rating_count
from public.pieces p
join public.places pl on pl.id = p.place_id and not pl.hidden
join public.profiles pr on pr.id = p.author_id
left join public.ratings r on r.piece_id = p.id
where not p.hidden
group by p.id, pr.is_house;

revoke all on public.piece_stats from public, anon, authenticated;
grant select on public.piece_stats to anon, authenticated;

-- contributor_scores: same signature; excludes pieces at hidden places; top 100.
create or replace function public.contributor_scores(p_city_slug text default null)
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
  join public.places pl on pl.id = pc.place_id and not pl.hidden
  where not pc.hidden
    and (p_city_slug is null or exists (
      select 1 from public.cities c
      where c.slug = p_city_slug and extensions.st_covers(c.boundary, pl.location)))
  group by pr.id, pr.handle
  order by 3 desc, pr.id
  limit 100;
$$;

-- rate_piece: not_found when the piece's place is hidden.
create or replace function public.rate_piece(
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
  where pc.id = p_piece_id and not pc.hidden and not pl.hidden;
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

-- claim_retry: the author or an admin, counted against the caller. Non-admins get
-- not_found for a hidden piece or a piece at a hidden place.
create or replace function public.claim_retry(p_piece_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select pc.author_id into v_author
  from public.pieces pc join public.places pl on pl.id = pc.place_id
  where pc.id = p_piece_id and (public.is_admin() or (not pc.hidden and not pl.hidden));
  if not found then
    raise exception 'not_found';
  end if;
  if v_author <> v_uid and not public.is_admin() then
    raise exception 'not_author';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 1));
  if (select count(*) from public.piece_events e
      where e.author_id = v_uid and e.kind in ('edit', 'retry') and e.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'rate_limited';
  end if;
  insert into public.piece_events (author_id, piece_id, kind) values (v_uid, p_piece_id, 'retry');
end;
$$;

-- pieces (and so piece_renditions, which follow them): non-admins also need a non-hidden place.
-- The subquery runs under the places policy, which already hides hidden places from non-admins.
drop policy pieces_select on public.pieces;
create policy pieces_select on public.pieces for select
  using (public.is_admin() or (not hidden and exists (select 1 from public.places pl where pl.id = place_id)));

revoke all on function public.contributor_scores(text) from public, anon, authenticated;
revoke all on function public.rate_piece(uuid, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.claim_retry(uuid) from public, anon, authenticated;
grant execute on function public.contributor_scores(text) to anon, authenticated;
grant execute on function public.rate_piece(uuid, int, float8, float8, float8) to authenticated;
grant execute on function public.claim_retry(uuid) to authenticated;
