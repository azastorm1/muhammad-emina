-- Обновление: приватные фото, видео и вопросы «Насколько вы близки к нам?».
-- Выполнить один раз в Supabase → SQL Editor. Повторный запуск ничего не ломает.
-- Правильные ответы сюда не входят: их добавляют отдельно, когда появятся вопросы (хранятся только хэши).

begin;

-- Фото и видео живут в одной таблице: так у видео сразу есть лайки и комментарии.
-- private — видят только Мухаммад, Эмина и те, кто ответил на вопросы.
alter table public.photos add column if not exists kind text not null default 'photo';
alter table public.photos add column if not exists private boolean not null default false;
alter table public.photos add column if not exists duration real;
alter table public.photos drop constraint if exists photos_kind_check;
alter table public.photos add constraint photos_kind_check check (kind in ('photo', 'video'));

-- Правильные ответы (только хэши). Через сайт их не прочитать: прав на таблицу нет ни у кого.
create table if not exists public.quiz_answers (
  qid text primary key,
  hash text not null
);
alter table public.quiz_answers enable row level security;
revoke all on public.quiz_answers from anon, authenticated;

-- Кто как отвечал: пройденные вопросы, когда прошёл всё, когда ошибся в последний раз.
create table if not exists public.quiz_pass (
  user_id uuid primary key references auth.users (id) on delete cascade,
  progress text[] not null default '{}',
  passed_at timestamptz,
  failed_at timestamptz,
  fails int not null default 0
);
alter table public.quiz_pass enable row level security;
revoke all on public.quiz_pass from anon, authenticated;

-- Ответил ли текущий гость на все вопросы
create or replace function public.is_close() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.quiz_pass q where q.user_id = auth.uid() and q.passed_at is not null)
$$;

-- Состояние для сайта: прошёл ли и сколько секунд ждать после ошибки
create or replace function public.quiz_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'passed', coalesce(bool_or(q.passed_at is not null), false),
    'wait', coalesce(max(greatest(0, ceil(extract(epoch from q.failed_at + interval '2 minutes' - now()))))::int, 0))
  from public.quiz_pass q where q.user_id = auth.uid()
$$;

-- Проверка одного ответа. Одна попытка: после ошибки всё начинается сначала,
-- а следующая попытка — через 2 минуты (так ответы не подобрать перебором).
create or replace function public.quiz_answer(p_qid text, p_answer text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  st public.quiz_pass;
  total int;
  done int;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  insert into public.quiz_pass (user_id) values (uid) on conflict (user_id) do nothing;
  select * into st from public.quiz_pass where user_id = uid for update;
  if st.passed_at is not null then
    return jsonb_build_object('ok', true, 'passed', true);
  end if;
  if st.failed_at is not null and st.failed_at > now() - interval '2 minutes' then
    return jsonb_build_object('ok', false, 'wait',
      greatest(1, ceil(extract(epoch from st.failed_at + interval '2 minutes' - now())))::int);
  end if;
  if not exists (
    select 1 from public.quiz_answers a
    where a.qid = p_qid
      and a.hash = encode(sha256(convert_to('close:' || p_qid || ':' || coalesce(p_answer, ''), 'UTF8')), 'hex')
  ) then
    update public.quiz_pass set progress = '{}', failed_at = now(), fails = fails + 1 where user_id = uid;
    return jsonb_build_object('ok', false);
  end if;
  update public.quiz_pass
    set progress = array(select distinct x from unnest(array_append(st.progress, p_qid)) as x)
    where user_id = uid
    returning * into st;
  select count(*) into total from public.quiz_answers;
  select count(*) into done from public.quiz_answers a where a.qid = any (st.progress);
  if total > 0 and done >= total then
    update public.quiz_pass set passed_at = now() where user_id = uid;
    return jsonb_build_object('ok', true, 'passed', true);
  end if;
  return jsonb_build_object('ok', true, 'passed', false);
end $$;

revoke all on function public.is_close() from public, anon;
revoke all on function public.quiz_status() from public, anon;
revoke all on function public.quiz_answer(text, text) from public, anon;
grant execute on function public.is_close() to authenticated;
grant execute on function public.quiz_status() to authenticated;
grant execute on function public.quiz_answer(text, text) to authenticated;

-- Приватное видят только Мухаммад, Эмина и ответившие на вопросы. Лайки и комментарии
-- приватных фото видны и ставятся только тем, кому видно само фото.
drop policy if exists photos_read on public.photos;
create policy photos_read on public.photos for select to authenticated
  using (not private or public.is_couple() or public.is_close());

drop policy if exists likes_read on public.likes;
drop policy if exists likes_add on public.likes;
create policy likes_read on public.likes for select to authenticated
  using (exists (select 1 from public.photos p where p.id = photo_id));
create policy likes_add on public.likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.photos p where p.id = photo_id));

drop policy if exists comments_read on public.comments;
drop policy if exists comments_add on public.comments;
create policy comments_read on public.comments for select to authenticated
  using (exists (select 1 from public.photos p where p.id = photo_id));
create policy comments_add on public.comments for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.photos p where p.id = photo_id));

-- Файлы: видео до 50 МБ (больше бесплатный Supabase не принимает).
-- Файл открывается, только если видно его фото или видео; обои видят все.
update storage.buckets
  set file_size_limit = 52428800,
      allowed_mime_types = array['image/jpeg', 'video/mp4', 'video/quicktime', 'video/webm']
  where id = 'photos';

drop policy if exists "photos files read" on storage.objects;
create policy "photos files read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (
    public.is_couple()
    or (storage.foldername(name))[1] = 'wallpaper'
    or exists (select 1 from public.photos p where p.full_path = objects.name or p.thumb_path = objects.name)
  ));

commit;
