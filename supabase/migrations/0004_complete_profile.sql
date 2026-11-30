-- Clients get no direct write access to profiles; the handle and terms timestamp are set only by complete_profile().
drop policy profiles_update_own on public.profiles;
revoke update on public.profiles from authenticated;
revoke update (handle, accepted_terms_at) on public.profiles from authenticated;

alter table public.profiles
  add constraint profiles_handle_not_admin check (handle is distinct from 'admin');

create function public.complete_profile(p_handle text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_handle text := lower(trim(coalesce(p_handle, '')));
  v_current text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select p.handle into v_current from public.profiles p where p.id = v_uid;
  if v_current is not null then
    raise exception 'already_complete';
  end if;
  if v_handle !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'invalid';
  end if;
  if v_handle in ('admin', 'guide') then
    raise exception 'taken';
  end if;
  begin
    update public.profiles set handle = v_handle, accepted_terms_at = now() where id = v_uid;
  exception when unique_violation then
    raise exception 'taken';
  end;
end;
$$;
revoke all on function public.complete_profile(text) from public, anon, authenticated;
grant execute on function public.complete_profile(text) to authenticated;
