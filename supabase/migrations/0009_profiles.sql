-- Public profiles ----------------------------------------------------------
-- Both functions are security definer (visits and ratings are not readable by callers),
-- return nothing for unknown handles and house accounts, and count only non-hidden
-- pieces at non-hidden places. Only aggregates are exposed, never individual visits or ratings.

create function public.profile_summary(p_handle text)
returns table (handle text, score int, piece_count int, places_covered int, places_visited int)
language sql stable security definer set search_path = ''
as $$
  select pr.handle,
         coalesce((select round(100 * sum(greatest(0, st.quality - 3.0)))::int
                   from public.pieces pc
                   join public.places pl on pl.id = pc.place_id and not pl.hidden
                   join public.piece_stats st on st.piece_id = pc.id
                   where pc.author_id = pr.id and not pc.hidden), 0),
         (select count(*)::int
          from public.pieces pc
          join public.places pl on pl.id = pc.place_id and not pl.hidden
          where pc.author_id = pr.id and not pc.hidden),
         (select count(distinct pc.place_id)::int
          from public.pieces pc
          join public.places pl on pl.id = pc.place_id and not pl.hidden
          where pc.author_id = pr.id and not pc.hidden),
         (select count(*)::int from public.visits v where v.user_id = pr.id)
  from public.profiles pr
  where pr.handle = lower(p_handle) and not pr.is_house;
$$;

create function public.profile_pieces(p_handle text, p_lang text)
returns table (piece_id uuid, place_id uuid, place_names jsonb, text text, quality numeric,
               rating_count int, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select pc.id, pl.id, pl.names, coalesce(rd.text, pc.original_text), st.quality, st.rating_count, pc.created_at
  from public.profiles pr
  join public.pieces pc on pc.author_id = pr.id and not pc.hidden
  join public.places pl on pl.id = pc.place_id and not pl.hidden
  join public.piece_stats st on st.piece_id = pc.id
  left join public.piece_renditions rd on rd.piece_id = pc.id and rd.lang = p_lang
  where pr.handle = lower(p_handle) and not pr.is_house
  order by pc.created_at desc, pc.id
  limit 100;
$$;

revoke all on function public.profile_summary(text) from public, anon, authenticated;
revoke all on function public.profile_pieces(text, text) from public, anon, authenticated;
grant execute on function public.profile_summary(text) to anon, authenticated;
grant execute on function public.profile_pieces(text, text) to anon, authenticated;
