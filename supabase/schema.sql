-- Esquema de la web (pégalo completo en Supabase → SQL Editor → Run). Se puede volver a correr sin problema.
-- Todo lleva "exam" para poder agregar otros exámenes en el futuro.

-- Ajustes generales: require_access = true hace que solo usuarios que pagaron vean todo el banco;
-- los demás ven la muestra gratis (preguntas y resúmenes con free = true).
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  require_access boolean not null default true
);
insert into public.app_settings (id, require_access) values (1, true) on conflict (id) do nothing;

-- Contenido (preguntas, simulacros, resúmenes)
create table if not exists public.items (
  exam text not null,
  id text not null,
  kind text not null,            -- pool | sim
  sim text,
  n int,
  area text,
  tema text,
  data jsonb not null,           -- la pregunta completa tal como la usa la web
  free boolean not null default false,  -- true = parte de la muestra gratis
  updated_at timestamptz not null default now(),
  primary key (exam, id)
);
alter table public.items add column if not exists free boolean not null default false;
-- hidden = true: pregunta oculta (por ejemplo, clave por verificar). Para activarla: Table Editor → items → hidden = false.
alter table public.items add column if not exists hidden boolean not null default false;
create table if not exists public.sims (
  exam text not null,
  id text not null,
  sort int not null default 0,
  data jsonb not null,
  primary key (exam, id)
);
create table if not exists public.temas (
  exam text not null,
  id text not null,
  data jsonb not null,
  free boolean not null default false,
  primary key (exam, id)
);
alter table public.temas add column if not exists free boolean not null default false;

-- Progreso de cada usuario (un documento por clave: study, attempt:<simulacro>, session:<bloque>)
create table if not exists public.user_docs (
  user_id uuid not null references auth.users (id) on delete cascade,
  exam text not null,
  key text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, exam, key)
);

-- Acceso pagado (lo escribe la función "mercadopago" con la clave de servicio; los usuarios solo leen el suyo)
create table if not exists public.access (
  user_id uuid not null references auth.users (id) on delete cascade,
  exam text not null,
  valid_until timestamptz not null,
  source text,
  created_at timestamptz not null default now(),
  primary key (user_id, exam)
);

-- Pagos de Mercado Pago (los escribe la función; cada usuario puede ver los suyos)
create table if not exists public.payments (
  id text primary key,                 -- id del pago en Mercado Pago
  user_id uuid references auth.users (id) on delete set null,
  exam text not null,
  status text not null,                -- approved, pending, rejected, refunded...
  status_detail text,
  amount numeric,
  currency text,
  live boolean,                        -- false = pago de prueba
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Reportes de errores en preguntas
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  exam text not null,
  item_id text not null,
  note text,
  created_at timestamptz not null default now()
);

create or replace function public.has_access(p_exam text)
returns boolean language sql stable security definer set search_path = public as $$
  select not coalesce((select require_access from public.app_settings where id = 1), false)
      or exists (select 1 from public.access a where a.user_id = auth.uid() and a.exam = p_exam and a.valid_until > now());
$$;
revoke all on function public.has_access(text) from public;
grant execute on function public.has_access(text) to authenticated;

alter table public.app_settings enable row level security;
alter table public.items enable row level security;
alter table public.sims enable row level security;
alter table public.temas enable row level security;
alter table public.user_docs enable row level security;
alter table public.access enable row level security;
alter table public.reports enable row level security;
alter table public.payments enable row level security;

drop policy if exists "ajustes legibles" on public.app_settings;
create policy "ajustes legibles" on public.app_settings for select to authenticated using (true);

drop policy if exists "banco para usuarios con acceso" on public.items;
create policy "banco para usuarios con acceso" on public.items for select to authenticated using (not hidden and (free or public.has_access(exam)));
-- la lista de simulacros (título y número de preguntas) la ven todos; sus preguntas siguen protegidas en items
drop policy if exists "simulacros para usuarios con acceso" on public.sims;
create policy "simulacros para usuarios con acceso" on public.sims for select to authenticated using (true);
drop policy if exists "temas para usuarios con acceso" on public.temas;
create policy "temas para usuarios con acceso" on public.temas for select to authenticated using (free or public.has_access(exam));

drop policy if exists "mis pagos" on public.payments;
create policy "mis pagos" on public.payments for select to authenticated using (user_id = auth.uid());

drop policy if exists "mi progreso" on public.user_docs;
create policy "mi progreso" on public.user_docs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "mi acceso" on public.access;
create policy "mi acceso" on public.access for select to authenticated using (user_id = auth.uid());

drop policy if exists "reportar" on public.reports;
create policy "reportar" on public.reports for insert to authenticated with check (user_id = auth.uid());

create index if not exists items_exam_idx on public.items (exam);
create index if not exists reports_item_idx on public.reports (exam, item_id);

-- Visitantes sin cuenta (rol anon): solo la muestra gratis (también está sola en prueba_sin_cuenta.sql)
-- Los visitantes sin cuenta (rol anon) solo pueden leer la muestra gratis: las preguntas con free = true
-- (las mismas 60 para todos) y los resúmenes con free = true. Nada más del banco, ni progreso, ni pagos.
grant usage on schema public to anon;
grant select on public.items, public.temas, public.sims to anon;

drop policy if exists "muestra para visitantes" on public.items;
create policy "muestra para visitantes" on public.items for select to anon using (free and not hidden);

drop policy if exists "resumenes gratis para visitantes" on public.temas;
create policy "resumenes gratis para visitantes" on public.temas for select to anon using (free);

-- La lista de simulacros (solo nombres y números de pregunta) se muestra con candado; sus preguntas siguen bloqueadas por la política de items.
drop policy if exists "lista de simulacros para visitantes" on public.sims;
create policy "lista de simulacros para visitantes" on public.sims for select to anon using (true);


-- Preguntas generadas con IA (función "generar"; también está sola en gen_items.sql)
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

-- Permisos de tabla. Los proyectos nuevos de Supabase ya no dan acceso automático a los roles
-- authenticated y service_role: sin estas líneas sale "permission denied for table items".
-- Las políticas de arriba siguen decidiendo qué filas ve cada usuario; anon solo lee la muestra gratis.
grant usage on schema public to authenticated, service_role;
grant select on public.app_settings, public.items, public.sims, public.temas, public.payments, public.access to authenticated;
grant select, insert, update, delete on public.user_docs to authenticated;
grant insert on public.reports to authenticated;
grant usage on all sequences in schema public to authenticated;
-- La función mercadopago usa service_role para guardar pagos y dar o quitar acceso.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
