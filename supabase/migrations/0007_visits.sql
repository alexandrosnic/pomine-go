-- Which of the given places has the signed-in user visited (earlier sessions included).
create function public.my_visited(p_place_ids uuid[])
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select v.place_id
  from public.visits v
  where v.user_id = auth.uid() and v.place_id = any(p_place_ids);
$$;

revoke all on function public.my_visited(uuid[]) from public, anon, authenticated;
grant execute on function public.my_visited(uuid[]) to authenticated;
