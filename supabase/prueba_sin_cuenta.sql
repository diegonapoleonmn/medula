-- Prueba gratis SIN cuenta. Pégalo en Supabase → SQL Editor → Run. Se puede volver a correr.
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
