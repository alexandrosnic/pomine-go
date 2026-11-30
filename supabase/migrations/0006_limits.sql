-- Durable limits and a validated place-creation path ----------------------
-- Posting, editing and retrying are counted in piece_events, which deletes never touch,
-- so deleting a piece does not give the author back posts or paid generation.

create table public.piece_events (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles on delete cascade,
  piece_id uuid, -- no foreign key: rows survive piece deletion
  kind text not null check (kind in ('post', 'edit', 'retry')),
  created_at timestamptz not null default now()
);
create index piece_events_author_idx on public.piece_events (author_id, created_at);

alter table public.piece_events enable row level security;
revoke all on public.piece_events from public, anon, authenticated;

-- pieces already posted in the last 24 hours count toward the limit
insert into public.piece_events (author_id, piece_id, kind, created_at)
select author_id, id, 'post', created_at from public.pieces
where created_at > now() - interval '24 hours';

create or replace function public.create_piece(p_place_id uuid, p_text text, p_lang text)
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
  if (select count(*) from public.piece_events e
      where e.author_id = v_uid and e.kind = 'post' and e.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'rate_limited';
  end if;

  insert into public.pieces (place_id, author_id, original_lang, original_text)
  values (p_place_id, v_uid, p_lang, v_text)
  returning id into v_id;
  insert into public.piece_events (author_id, piece_id, kind) values (v_uid, v_id, 'post');
  return v_id;
end;
$$;

-- Edits keep ratings, clear the author's own recording (it no longer matches the text),
-- and share a cap of 30 per 24 hours with retries.
create or replace function public.update_piece(p_piece_id uuid, p_text text, p_lang text)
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

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 1));
  if (select count(*) from public.piece_events e
      where e.author_id = v_uid and e.kind in ('edit', 'retry') and e.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'rate_limited';
  end if;

  update public.pieces
  set original_text = v_text, original_lang = p_lang, own_audio_path = null, updated_at = now()
  where id = p_piece_id;
  insert into public.piece_events (author_id, piece_id, kind) values (v_uid, p_piece_id, 'edit');
end;
$$;

-- Called before regenerating a piece's renditions: the author or an admin, counted against the caller.
create function public.claim_retry(p_piece_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select pc.author_id into v_author from public.pieces pc where pc.id = p_piece_id;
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

-- Clients cannot write places directly: names, source_ref and the rest are fixed here.
create function public.create_place(p_name text, p_lat float8, p_lng float8) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if (select p.handle from public.profiles p where p.id = v_uid) is null then
    raise exception 'profile_incomplete';
  end if;
  v_name := regexp_replace(coalesce(p_name, ''), '^\s+|\s+$', '', 'g');
  if char_length(v_name) not between 2 and 80
     or p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid';
  end if;
  insert into public.places (source, names, location, created_by)
  values ('user', jsonb_build_object('und', v_name),
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography, v_uid)
  returning id into v_id;
  return v_id;
end;
$$;

revoke insert on public.places from authenticated;
drop policy places_insert on public.places;

revoke all on function public.claim_retry(uuid) from public, anon, authenticated;
revoke all on function public.create_place(text, float8, float8) from public, anon, authenticated;
grant execute on function public.claim_retry(uuid) to authenticated;
grant execute on function public.create_place(text, float8, float8) to authenticated;
