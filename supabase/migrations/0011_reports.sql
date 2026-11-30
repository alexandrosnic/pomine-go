-- Reports ------------------------------------------------------------------
-- Reports are created only through report_content(); clients can no longer insert directly.

-- existing rows (none in practice) must satisfy the new check
update public.reports set reason = left(coalesce(nullif(btrim(reason), ''), '(none)'), 300);
alter table public.reports alter column reason set not null;
alter table public.reports add constraint reports_reason_length check (char_length(reason) between 1 and 300);

drop policy reports_insert_own on public.reports;
revoke insert on public.reports from public, anon, authenticated;

create function public.report_content(p_target_type text, p_target_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_handle text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select handle into v_handle from public.profiles where id = v_uid;
  if v_handle is null then
    raise exception 'profile_incomplete';
  end if;
  if p_target_type is null or p_target_type not in ('piece', 'place') or p_target_id is null
     or v_reason = '' or char_length(v_reason) > 300 then
    raise exception 'invalid';
  end if;

  -- one caller at a time, so the count and the insert below cannot race
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 2));

  if p_target_type = 'place' then
    if not exists (select 1 from public.places pl where pl.id = p_target_id and (public.is_admin() or not pl.hidden)) then
      raise exception 'not_found';
    end if;
  else
    if not exists (
      select 1 from public.pieces pc join public.places pl on pl.id = pc.place_id
      where pc.id = p_target_id and (public.is_admin() or (not pc.hidden and not pl.hidden))) then
      raise exception 'not_found';
    end if;
  end if;

  -- a repeat of an open report is a no-op
  if exists (
    select 1 from public.reports r
    where r.reporter_id = v_uid and r.target_type = p_target_type and r.target_id = p_target_id and r.resolved_at is null) then
    return;
  end if;

  if (select count(*) from public.reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'rate_limited';
  end if;

  insert into public.reports (reporter_id, target_type, target_id, reason)
  values (v_uid, p_target_type, p_target_id, v_reason);
end;
$$;

revoke all on function public.report_content(text, uuid, text) from public, anon, authenticated;
grant execute on function public.report_content(text, uuid, text) to authenticated;
