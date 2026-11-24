-- De dónde salió cada vacante (LinkedIn, OCC, Computrabajo, página de la empresa, referido…).
-- `source` sigue siendo el buscador por el que la app la encontró.

alter table public.offers add column if not exists origin text;
create index if not exists offers_origin_idx on public.offers (user_id, origin);
create index if not exists offers_city_idx on public.offers (user_id, city);

-- Rellenar el histórico a partir del link y del buscador.
update public.offers set origin = case
  when url ~* '://([a-z0-9-]+\.)*linkedin\.'       then 'LinkedIn'
  when url ~* '://([a-z0-9-]+\.)*occ\.com'         then 'OCC'
  when url ~* 'computrabajo\.'                      then 'Computrabajo'
  when url ~* '://([a-z0-9-]+\.)*indeed\.'         then 'Indeed'
  when url ~* 'glassdoor\.'                         then 'Glassdoor'
  when url ~* 'bumeran\.'                           then 'Bumeran'
  when url ~* 'adzuna\.'                            then 'Adzuna'
  when url ~* 'workable\.com'                       then 'Workable'
  when url ~* 'weworkremotely\.'                    then 'We Work Remotely'
  when url ~* 'workingnomads\.'                     then 'Working Nomads'
  when url ~* 'dynamitejobs\.'                      then 'Dynamite Jobs'
  when url ~* 'greenhouse\.io|lever\.co|myworkdayjobs|workday\.com|smartrecruiters|teamtailor|recruitee|bamboohr|ashbyhq|successfactors|taleo|icims|oraclecloud|jobvite|breezy\.hr|personio|gupy\.io|://(www\.)?(jobs|careers|empleos|trabajos|vacantes)\.'
                                                    then 'Página de la empresa'
  when source = 'linkedin'       then 'LinkedIn'
  when source = 'adzuna'         then 'Adzuna'
  when source = 'workable'       then 'Workable'
  when source = 'weworkremotely' then 'We Work Remotely'
  when source = 'workingnomads'  then 'Working Nomads'
  when source = 'dynamitejobs'   then 'Dynamite Jobs'
end
where origin is null;

-- Ciudades: las alcaldías y variantes de la CDMX cuentan como "Ciudad de México".
update public.offers set city = 'Ciudad de México'
where lower(city) in (
  'álvaro obregón', 'alvaro obregon', 'azcapotzalco', 'benito juárez', 'benito juarez', 'coyoacán', 'coyoacan',
  'cuajimalpa', 'cuajimalpa de morelos', 'cuauhtémoc', 'cuauhtemoc', 'gustavo a. madero', 'iztacalco', 'iztapalapa',
  'la magdalena contreras', 'magdalena contreras', 'miguel hidalgo', 'milpa alta', 'tláhuac', 'tlahuac', 'tlalpan',
  'venustiano carranza', 'xochimilco', 'cdmx', 'ciudad de mexico', 'mexico city', 'área metropolitana de ciudad de méxico',
  'area metropolitana de ciudad de mexico', 'zona metropolitana del valle de méxico'
);
