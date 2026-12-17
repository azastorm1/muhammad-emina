-- Хранилище для сайта «Мухаммад & Эмина». Выполнить один раз в Supabase → SQL Editor.
--
-- Кто что может:
--   Мухаммад и Эмина (два аккаунта ниже) — всё: загружать и удалять фото, подписи, песни,
--     удалять любые комментарии.
--   Гости (анонимный вход + имя с формы) — смотреть фото, ставить лайки,
--     писать комментарии и удалять свои.

create or replace function public.is_couple() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'email', '') in ('muhammad@example.com', 'emina@example.com')
$$;

-- Люди: имя и почта, которые гость пишет при входе
create table if not exists public.people (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  email text not null default '' check (char_length(email) <= 254),
  is_couple boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  full_path text not null,
  thumb_path text not null,
  caption text not null default '' check (char_length(caption) <= 200),
  author text not null default '',
  music text check (music is null or char_length(music) <= 2000),
  width int,
  height int,
  created_at timestamptz not null default now()
);

create table if not exists public.likes (
  photo_id uuid not null references public.photos (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  is_couple boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (photo_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  is_couple boolean not null default false,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists comments_photo_idx on public.comments (photo_id, created_at);

create table if not exists public.settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

-- Имя автора и отметку «это Мухаммад или Эмина» ставит сервер, а не браузер:
-- подделать их нельзя.
create or replace function public.stamp_person() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.is_couple := public.is_couple();
  end if;
  return new;
end $$;

create or replace function public.stamp_author() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.is_couple := public.is_couple();
    new.name := coalesce((select p.name from public.people p where p.user_id = auth.uid()), 'Гость');
  end if;
  return new;
end $$;

drop trigger if exists people_stamp on public.people;
create trigger people_stamp before insert or update on public.people
  for each row execute function public.stamp_person();
drop trigger if exists likes_stamp on public.likes;
create trigger likes_stamp before insert on public.likes
  for each row execute function public.stamp_author();
drop trigger if exists comments_stamp on public.comments;
create trigger comments_stamp before insert on public.comments
  for each row execute function public.stamp_author();

-- Права доступа. В новых проектах Supabase таблицы не открыты для вошедших
-- пользователей по умолчанию, поэтому права выдаются явно; построчно их ограничивают правила ниже.
grant select, insert, update on public.people to authenticated;
grant select, insert, update, delete on public.photos to authenticated;
grant select, insert, delete on public.likes to authenticated;
grant select, insert, delete on public.comments to authenticated;
grant select, insert, update, delete on public.settings to authenticated;
grant execute on function public.is_couple() to authenticated;
revoke all on public.people, public.photos, public.likes, public.comments, public.settings from anon;
revoke truncate, trigger, references on public.people, public.photos, public.likes, public.comments, public.settings
  from authenticated;

alter table public.people enable row level security;
alter table public.photos enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.settings enable row level security;

drop policy if exists people_read on public.people;
drop policy if exists people_add on public.people;
drop policy if exists people_edit on public.people;
create policy people_read on public.people for select to authenticated
  using (user_id = auth.uid() or public.is_couple());
create policy people_add on public.people for insert to authenticated
  with check (user_id = auth.uid());
create policy people_edit on public.people for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists photos_read on public.photos;
drop policy if exists photos_add on public.photos;
drop policy if exists photos_edit on public.photos;
drop policy if exists photos_delete on public.photos;
create policy photos_read on public.photos for select to authenticated using (true);
create policy photos_add on public.photos for insert to authenticated with check (public.is_couple());
create policy photos_edit on public.photos for update to authenticated
  using (public.is_couple()) with check (public.is_couple());
create policy photos_delete on public.photos for delete to authenticated using (public.is_couple());

drop policy if exists likes_read on public.likes;
drop policy if exists likes_add on public.likes;
drop policy if exists likes_delete on public.likes;
create policy likes_read on public.likes for select to authenticated using (true);
create policy likes_add on public.likes for insert to authenticated with check (user_id = auth.uid());
create policy likes_delete on public.likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists comments_read on public.comments;
drop policy if exists comments_add on public.comments;
drop policy if exists comments_delete on public.comments;
create policy comments_read on public.comments for select to authenticated using (true);
create policy comments_add on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy comments_delete on public.comments for delete to authenticated
  using (user_id = auth.uid() or public.is_couple());

drop policy if exists settings_read on public.settings;
drop policy if exists settings_add on public.settings;
drop policy if exists settings_edit on public.settings;
drop policy if exists settings_delete on public.settings;
create policy settings_read on public.settings for select to authenticated using (true);
create policy settings_add on public.settings for insert to authenticated with check (public.is_couple());
create policy settings_edit on public.settings for update to authenticated
  using (public.is_couple()) with check (public.is_couple());
create policy settings_delete on public.settings for delete to authenticated using (public.is_couple());

-- Файлы фото: закрытая папка, смотреть может любой вошедший, менять — только вы двое
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 20971520, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "photos files read" on storage.objects;
drop policy if exists "photos files add" on storage.objects;
drop policy if exists "photos files change" on storage.objects;
drop policy if exists "photos files delete" on storage.objects;
create policy "photos files read" on storage.objects for select to authenticated
  using (bucket_id = 'photos');
create policy "photos files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_couple());
create policy "photos files change" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_couple());
create policy "photos files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_couple());
