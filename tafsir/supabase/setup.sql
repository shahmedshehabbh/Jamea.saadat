-- جدول دروس التفسير. يُشغَّل مرة واحدة في SQL Editor لنفس مشروع Supabase الخاص بموقع جامع السعادات.
-- لا يمس جدول lectures. الصلاحيات نفسها: القراءة للجميع، والكتابة للمشرف (app_metadata.role = admin).
create table if not exists public.tafsir_lessons (
  id bigint primary key,
  surahs integer[] not null default '{}',
  title text not null,
  lesson_no integer,
  ayahs text not null default '',
  series text not null default '',
  iso_date text not null default '',
  date text not null default '',
  minutes integer,
  audio_url text not null default '',
  summary text not null default '',
  points jsonb not null default '[]'::jsonb,
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.tafsir_lessons enable row level security;

drop policy if exists "Anyone can read tafsir lessons" on public.tafsir_lessons;
create policy "Anyone can read tafsir lessons"
  on public.tafsir_lessons for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins can add tafsir lessons" on public.tafsir_lessons;
create policy "Admins can add tafsir lessons"
  on public.tafsir_lessons for insert
  to authenticated
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "Admins can edit tafsir lessons" on public.tafsir_lessons;
create policy "Admins can edit tafsir lessons"
  on public.tafsir_lessons for update
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
