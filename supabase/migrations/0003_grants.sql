-- Permisos para la API de Supabase.
-- Los proyectos nuevos de Supabase no exponen automáticamente las tablas creadas por SQL.
-- RLS sigue activo: "authenticated" solo ve y edita sus propias filas.
grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on public.offers      to authenticated, service_role;
grant select, insert, update, delete on public.cvs         to authenticated, service_role;
grant select, insert, update, delete on public.search_runs to authenticated, service_role;

grant execute on function public.match_cvs(vector, uuid) to authenticated, service_role;
