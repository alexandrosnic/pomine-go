-- City: Nicosia, 8 km buffer around 35.1740 N, 33.3640 E
insert into public.cities (slug, name, boundary)
values (
  'nicosia',
  '{"en": "Nicosia", "el": "Λευκωσία", "tr": "Lefkoşa"}'::jsonb,
  st_buffer(st_setsrid(st_makepoint(33.3640, 35.1740), 4326)::geography, 8000)
)
on conflict (slug) do nothing;

-- House profile "guide": needs an auth.users row for the foreign key, with no usable login
-- (no password hash, unconfirmed placeholder address).
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '00000000-0000-0000-0000-00000000a11d', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'guide@house.invalid', '',
  '', '', '', '', '', '', '', '',
  '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

-- the auth.users trigger created the profile row; mark it as the house profile
update public.profiles set handle = 'guide', is_house = true
where id = '00000000-0000-0000-0000-00000000a11d';
