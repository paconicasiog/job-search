# Doble filtro de salario, elegibilidad e ingesta de vacantes

## Reglas del doble filtro

| Tipo de contratación (`salary_threshold_type`) | Piso (bruto mensual) |
|---|---|
| `remote`: remoto para empresa extranjera o contratación internacional, pago en USD, sin nómina mexicana | **≥ $4,000 USD** |
| `mexico_local`: híbrido o presencial en México, nómina o contratación en México (aunque la empresa sea extranjera) | **≥ $90,000 MXN** |
| `unknown`: no se puede determinar | no se aplica → **por verificar** |

Cómo se evalúa el salario (`salary_filter`, implementado en `lib/salaryNorm.ts`):

- `meets`: el **mínimo publicado** cumple el piso. Es el único caso en que `meets_threshold = true`.
- `below`: el máximo publicado **no supera** el piso (`meets_threshold = false`). Ejemplo: $2,800–$4,000 USD está fuera, porque el mínimo no llega a 4,000.
- `upper_only`: el rango cruza el piso, así que solo cumple la parte alta (`meets_threshold = null`).
- `verify`: no hay salario publicado, solo hay una estimación, el salario es neto o no se pudo clasificar el tipo (`meets_threshold = null`).

Normalización a bruto mensual:

- Un salario anual se divide entre 12.
- Uno por hora se multiplica por **173.33** (40 h × 52 semanas ÷ 12).
- Uno por día se multiplica por 21.67 y uno por semana por 4.33.

Reglas adicionales:

- **Bono, comisiones y equity** se guardan en `bonus_equity_note` y **nunca** cuentan para el piso.
- **Neto:** nunca se presenta como bruto. En México no hay una regla de conversión simple, porque el ISR es por tramos. Por eso un neto que alcanza o supera el piso queda en `verify`. Solo se marca `below` si, aun suponiendo que el bruto fuera 1.5 × el neto, seguiría debajo del piso.
- **Sin aclarar si es bruto o neto:**
  - En USD u otra moneda extranjera se asume bruto, porque así se publican los sueldos en EE. UU. y en remoto internacional. El supuesto queda anotado en `salary_note`.
  - En MXN no se asume nada.
- **Tipo de cambio:** se obtiene del BCE vía Frankfurter, con fecha. Se guarda en `fx_rate_used` y `fx_date`. Si no responde, las conversiones quedan vacías y la vacante queda en `verify`. Nunca se usa un tipo de cambio inventado.
- **Estimación de la IA** (`suggested_salary_*`): se rotula como "Estimado IA" y nunca cumple el piso. Si no hay evidencia suficiente, devuelve `null` con confianza baja.

Elegibilidad (`eligibility_status`):

- Valores: `eligible`, `ineligible` o `unknown`.
- `eligibility_reason` guarda la cita de la vacante que justifica la clasificación.
- La IA (`lib/enrich.ts`) la clasifica con la vacante completa. Si no hay IA, se aplican reglas deterministas (`lib/eligibility.ts`).
- Si la vacante no lo dice, queda `unknown`. Nunca se inventa.

Decisión combinada (`decision`):

- `ready` (lista para aplicar): salario `meets` **y** `eligible`.
- `out` (fuera): salario `below` **o** `ineligible`. El motivo va en `filter_out_reason`: salario, elegibilidad o ambos.
- `review` (revisar antes de aplicar): todo lo demás.
- Nada se borra.

## Importar vacantes de Muse

- **En la app:** página `/importar`. Se sube el JSON o se pega, con la opción "Solo simular". Corre con tu sesión y RLS, sin la llave de servicio, que nunca va en Vercel.
- **En la terminal:** `npm run import:manual -- job-search-seed.json --dry-run`. Hay que quitar `--dry-run` para que escriba. Necesita `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `OWNER_USER_ID`.

Mapeo del JSON a la tabla `offers`. El dueño es `user_id`; en esta base no existe `owner_user_id`.

| JSON | `offers` |
|---|---|
| title, company, url, location, work_mode, salary, category, match_note | mismas columnas |
| source (`manual`) | `source` (el buscador) |
| portal de la URL (Near, Puente, Get on Board…) o campo `origin` | `origin` (dónde estaba publicada) |
| dedupe_key | `dedupe_key`, normalizada igual que las de la búsqueda diaria |
| status | `status`, solo al crear; nunca se sobrescribe |
| posted | `posted_at` |
| salary_threshold_type, eligibility_status | mismas columnas (sirven de entrada al doble filtro) |
| meets_threshold | se **recalcula**; si el JSON trae otro valor, se anota en el reporte |

La deduplicación tiene tres capas:

1. `dedupe_key`: misma empresa y mismo puesto.
2. URL canónica (`lib/canonical.ts`):
   - quita utm y demás rastreo;
   - pone el host en minúsculas;
   - quita la diagonal final;
   - unifica las URLs de LinkedIn por id.
3. Difusa: misma empresa, título parecido (≥ 0.75) y misma ubicación. Esta vacante **sí se crea**, pero queda marcada en `possible_duplicate_of`, y su fuente se agrega en `sources` de la original.

Al volver a ver una vacante:

- **Se actualizan** `last_seen_at`, el salario normalizado, la descripción (si la nueva es más larga) y `sources`.
- **Nunca se tocan** `status`, `notes`, `applied_at`, el CV enviado, el canal, las preguntas del formulario ni el salario que pediste.

Cada corrida queda registrada en `ingest_runs`: cuántas llegaron, nuevas, duplicadas, posibles duplicados, inválidas y el detalle por fila.

## Fuentes manuales: Near, Puente, Pavago y Lupa Hire

Revisión del 3 de diciembre de 2026:

| Fuente | Qué es | ¿Se puede importar automáticamente? |
|---|---|---|
| Near (hirewithnear.com) | Agencia que coloca talento LATAM en empresas de EE. UU. Tiene una página de vacantes (find-a-job / careers.hirewithnear.com). | No encontré RSS ni API pública. No confirmé que sus términos permitan leer la página de forma automática, así que por precaución **queda como manual vía Muse**. |
| Puente Talent Partners | Agencia que coloca talento LATAM en empresas de EE. UU., en remoto y con pago en USD. Publica en Get on Board. | Sin página o feed propio. Sus vacantes aparecen en Get on Board → **manual vía Muse**, con origen "Get on Board". |
| Pavago (pavago.co) | Agencia LATAM. Publica en Remotive, We Work Remotely, Jobgether y Get on Board. | No encontré feed propio. We Work Remotely **ya se busca automáticamente** (RSS). El resto queda **manual vía Muse**. |
| Lupa Hire | Agencia de reclutamiento, staffing y nómina LATAM. Publica a veces en Get on Board. | Sin bolsa pública → **manual vía Muse**. |

Opción a futuro, si quieres más cobertura de estas agencias:

- Get on Board y Remotive tienen APIs públicas documentadas, pero antes de integrarlas hay que leer sus términos (atribución y límites de uso).
- Mientras tanto, el origen se detecta solo por el dominio de la URL: Near, Puente, Pavago, Lupa Hire, Get on Board, Remotive y Jobgether.

## Vigencia de los links

- `npm run check-links` corre en GitHub Actions después de la búsqueda diaria.
- Revisa hasta 150 vacantes activas cuya última revisión tenga más de 3 días.
- Marca `link_status` así:
  - `vivo`;
  - `posible_cerrada`: el link da 404 o 410, o la página dice "no longer accepting applications" o algo equivalente;
  - `no_verificado`: el portal bloquea robots (por ejemplo LinkedIn con 999 o 429, o un 403).
- **Nunca** cambia el estado de la vacante ni borra nada.

## Tests

```bash
npm test          # 48 tests: normalización, doble filtro, elegibilidad, URL canónica, dedupe y upsert
npm run typecheck
```

Prueba de aceptación en el Supabase local con Docker. Nunca toca producción.

```bash
npx supabase@3.5.0 start -x studio,imgproxy,edge-runtime,logflare,vector,realtime,storage-api,mailpit,postgres-meta,supavisor
eval "$(npx supabase@3.5.0 status -o env | grep -E '^(API_URL|SERVICE_ROLE_KEY)=' | sed 's/^API_URL=/export SUPABASE_URL=/; s/^SERVICE_ROLE_KEY=/export SUPABASE_SERVICE_ROLE_KEY=/')"
export OWNER_USER_ID=$(node --import tsx tests/acceptance/setup-local.ts)
npm run import:manual -- tests/fixtures/muse-30.json   # 1a: crea las que no existen
npm run import:manual -- tests/fixtures/muse-30.json   # 2a: crea 0
```
