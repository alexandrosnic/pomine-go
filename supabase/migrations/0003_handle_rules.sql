-- Handles are stored lower-case: 3 to 20 characters of a-z, 0-9 and underscore (or null until chosen).
alter table public.profiles
  add constraint profiles_handle_format check (handle is null or handle ~ '^[a-z0-9_]{3,20}$');
