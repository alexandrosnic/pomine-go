-- Adding places and pieces ------------------------------------------------
-- create_piece / update_piece are the only way to write pieces (clients have no insert or
-- update grant). Every function revokes the default execute grants and grants only what it needs.

alter table public.places
  add constraint places_radius_m_check check (radius_m between 20 and 500);
alter table public.pieces
  add constraint pieces_original_lang_check check (original_lang in ('el', 'en', 'tr', 'und'));

-- Users must not choose a place's radius: client inserts always get the default (100).
create function public.places_default_radius() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.radius_m := 100;
  end if;
  return new;
end;
$$;

create trigger places_default_radius
  before insert on public.places
  for each row execute function public.places_default_radius();

-- Visible places within p_m metres of a point (used to spot duplicates when a place is added).
create function public.places_within(p_lat float8, p_lng float8, p_m int)
returns setof public.places
language sql stable security definer set search_path = ''
as $$
  select pl.*
  from public.places pl
  where not pl.hidden
    and extensions.st_dwithin(
      pl.location,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
      p_m)
  order by extensions.st_distance(
      pl.location,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography),
    pl.id;
$$;

-- Length is counted on trimmed text, as validatePieceText does (80 to 1200 characters).
create function public.create_piece(p_place_id uuid, p_text text, p_lang text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_text text;
  v_len int;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if (select p.handle from public.profiles p where p.id = v_uid) is null then
    raise exception 'profile_incomplete';
  end if;
  if p_lang is null or p_lang not in ('el', 'en', 'tr', 'und') then
    raise exception 'invalid_lang';
  end if;
  v_text := regexp_replace(coalesce(p_text, ''), '^\s+|\s+$', '', 'g');
  v_len := char_length(v_text);
  if v_len < 80 then
    raise exception 'too_short';
  end if;
  if v_len > 1200 then
    raise exception 'too_long';
  end if;
  if not exists (select 1 from public.places pl where pl.id = p_place_id and not pl.hidden) then
    raise exception 'not_found';
  end if;

  -- serialise one account's posts so concurrent calls cannot slip past the limit
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if (select count(*) from public.pieces pc
      where pc.author_id = v_uid and pc.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'rate_limited';
  end if;

  insert into public.pieces (place_id, author_id, original_lang, original_text)
  values (p_place_id, v_uid, p_lang, v_text)
  returning id into v_id;
  return v_id;
end;
$$;

-- Editing keeps the piece's ratings and does not count toward the posting limit.
create function public.update_piece(p_piece_id uuid, p_text text, p_lang text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_text text;
  v_len int;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if (select p.handle from public.profiles p where p.id = v_uid) is null then
    raise exception 'profile_incomplete';
  end if;
  if p_lang is null or p_lang not in ('el', 'en', 'tr', 'und') then
    raise exception 'invalid_lang';
  end if;
  select pc.author_id into v_author
  from public.pieces pc join public.places pl on pl.id = pc.place_id and not pl.hidden
  where pc.id = p_piece_id and not pc.hidden;
  if not found then
    raise exception 'not_found';
  end if;
  if v_author <> v_uid then
    raise exception 'not_author';
  end if;
  v_text := regexp_replace(coalesce(p_text, ''), '^\s+|\s+$', '', 'g');
  v_len := char_length(v_text);
  if v_len < 80 then
    raise exception 'too_short';
  end if;
  if v_len > 1200 then
    raise exception 'too_long';
  end if;
  update public.pieces
  set original_text = v_text, original_lang = p_lang, updated_at = now()
  where id = p_piece_id;
end;
$$;

revoke all on function public.places_default_radius() from public, anon, authenticated;
revoke all on function public.places_within(float8, float8, int) from public, anon, authenticated;
revoke all on function public.create_piece(uuid, text, text) from public, anon, authenticated;
revoke all on function public.update_piece(uuid, text, text) from public, anon, authenticated;

grant execute on function public.places_within(float8, float8, int) to anon, authenticated;
grant execute on function public.create_piece(uuid, text, text) to authenticated;
grant execute on function public.update_piece(uuid, text, text) to authenticated;
