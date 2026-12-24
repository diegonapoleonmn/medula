-- Preguntas generadas con IA (función "generar"). Pégalo en Supabase → SQL Editor → Run. Se puede volver a correr.
create table if not exists public.gen_items (
  id text primary key,                 -- "g-..." (el mismo id que usa la web)
  user_id uuid not null references auth.users (id) on delete cascade,
  exam text not null,
  source_id text not null,             -- la pregunta del banco que la originó
  data jsonb not null,                 -- la pregunta completa, con el mismo formato del banco
  created_at timestamptz not null default now(),
  unique (user_id, exam, source_id)
);
create index if not exists gen_items_user_day_idx on public.gen_items (user_id, created_at);
alter table public.gen_items enable row level security;
drop policy if exists "mis generadas" on public.gen_items;
create policy "mis generadas" on public.gen_items for select to authenticated using (user_id = auth.uid());
-- Los usuarios solo leen las suyas; solo la función (service_role) escribe.
grant select on public.gen_items to authenticated;
grant all on public.gen_items to service_role;
