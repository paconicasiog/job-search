# Guía de armado — Mi búsqueda de empleo

Plataforma personal que **cada mañana busca ofertas en CDMX, México y remoto LATAM**, las puntúa con IA contra tus CVs y las deja en una **bandeja** donde decides “Hace sentido” o “No”. Luego les das **seguimiento** (por aplicar → aplicada → entrevista → oferta) desde el celular o la laptop.

Tiempo estimado: **45–60 min** la primera vez. Costo: **$0 de infraestructura** + centavos diarios de OpenAI.

---

## 0. Qué hay en esta carpeta

| Parte | Dónde | Qué hace |
|---|---|---|
| Base de datos | `supabase/migrations/0001_init.sql` | Tablas de ofertas, CVs (con vectores) y bitácora de búsquedas. Cada fila solo la ve su dueño (RLS). |
| Búsqueda diaria | `scripts/daily-search.ts` + `.github/workflows/daily-search.yml` | Corre en GitHub Actions a las 7:00 am (CDMX): busca, filtra, puntúa y guarda. |
| Lógica | `lib/` | Fuentes, filtro de antigüedad, ubicación y rol, vectores + puntaje con IA. |
| App web | `app/` | Bandeja, Seguimiento, Detalle, Agregar oferta y CVs. Se instala en el celular como app. |
| Tu configuración | `config/search.json` | Roles, palabras clave, reglas de ubicación, idiomas y metas. **Edítalo a tu gusto.** |

**Portales que revisa cada día:**

| Portal | Cómo | Llave |
|---|---|---|
| LinkedIn | Páginas públicas de empleos (CDMX, México, remoto LATAM) | No |
| Workable | Buscador público de jobs.workable.com, ubicación “Mexico” | No |
| We Work Remotely | RSS (trae región: “Latin America Only”, “USA Only”…) | No |
| Working Nomads | API pública (últimas publicaciones) | No |
| Dynamite Jobs | Categorías Data Analyst, Management & Operations y Business Dev; lee los países aceptados de cada ficha | No |
| Adzuna | API oficial México | Sí (gratis) |
| JSearch | Google for Jobs: OCC, Indeed, Glassdoor, sitios de empresas | Sí (gratis) |

> **Simplify** no se incluye: no tiene acceso público (requiere cuenta) y se enfoca en EE. UU. Si ves algo ahí, usa **Agregar**.

**Cómo se decide si una oferta aparece:**
0. **Antigüedad:** solo publicaciones de **menos de 7 días** (`search.max_age_days`). Si un portal no da fecha se conserva con la etiqueta “fecha desconocida” (cámbialo con `keep_unknown_date: false`).
1. **Título** parecido a tus roles (Data Analyst, Head of Data, Chief of Staff, Head of Ops, BI) → si no, se ignora sin gastar IA.
2. **Ubicación**: CDMX y área metropolitana, cualquier oferta “México” aunque no diga ciudad, LATAM, o remoto que lo diga explícitamente. Lo de otro país sin “remoto/LATAM” se ignora.
3. **Ya guardada** → no se repite: se compara por **link** y por **empresa + puesto**, contra todo lo que tienes en cualquier estado (bandeja, seguimiento, descartadas o agregadas a mano). Lo que descartas no vuelve.
4. **IA**: vectoriza la oferta, la compara con tus CVs (pgvector) y con el CV ganador puntúa 0–100: técnico 30 %, experiencia 25 %, cultura 15 %, carrera 30 %. Además revisa ubicación e idioma: lo que falla queda en “Filtradas” al fondo de la bandeja, por si quieres rescatarlo.

---

## 1. Requisitos en tu laptop

```bash
node --version   # 22 o más nuevo
```

```bash
gh auth status   # GitHub CLI con sesión iniciada
```

Instala dependencias (en esta carpeta):

```bash
cd ~/Desktop/job-search
```

```bash
npm install
```

---

## 2. Crear las cuentas (todas gratis)

| Servicio | Para qué | Dónde |
|---|---|---|
| **Supabase** | Base de datos + login | https://supabase.com → *New project* (región: **East US** o la más cercana). Guarda la contraseña de la base en tu gestor de contraseñas. |
| **Vercel** | Publicar la web | https://vercel.com → entra con tu cuenta de GitHub. |
| **OpenAI** | IA y vectores | https://platform.openai.com → *API keys* → *Create new secret key*. |
| **Adzuna** *(opcional, recomendado)* | Segunda fuente de ofertas en México | https://developer.adzuna.com → regístrate → copia *App ID* y *App Key*. |
| **JSearch** *(opcional, recomendado)* | Agrega Google for Jobs (OCC, Indeed, sitios de empresas…) | https://rapidapi.com → busca **JSearch** → *Subscribe* al plan **Basic (gratis)** → copia tu *X-RapidAPI-Key*. |

> Con solo LinkedIn ya funciona. Adzuna y JSearch dan más cobertura y respaldo si LinkedIn bloquea algún día.

---

## 3. Preparar Supabase

1. **Crear las tablas.** En tu proyecto: *SQL Editor* → *New query* → pega todo el contenido de `supabase/migrations/0001_init.sql` → **Run**. Debe decir *Success*. (Si ya lo habías ejecutado antes de que se agregaran Workable/WWR/Working Nomads/Dynamite, ejecuta también `0002_more_sources.sql`.) Luego ejecuta igual **`0003_grants.sql`** (da permisos a la API; sin él la app responde *permission denied*).
2. **Código de acceso por correo.** *Authentication* → *Emails* (o *Email Templates*) → plantilla **Magic Link** → agrega una línea con el código, por ejemplo:
   ```html
   <p>Tu código para entrar: <strong>{{ .Token }}</strong></p>
   ```
   Guarda. (En el celular es más cómodo escribir el código que abrir el enlace.)
3. **Copia tus llaves.** *Project Settings* → *API* (o *API Keys*):
   - **Project URL** → `https://xxxx.supabase.co`
   - **anon / publishable key** → pública, protegida por RLS
   - **service_role / secret key** → **secreta**: solo va en `.env.local` y en GitHub Secrets, nunca en Vercel ni en el navegador.

---

## 4. Configurar y probar en tu laptop

```bash
cp .env.example .env.local
```

Abre `.env.local` y llena: las 4 variables de Supabase, `ALLOWED_EMAIL` (tu correo), `OPENAI_API_KEY` y, si las tienes, las de Adzuna/JSearch. Deja `OWNER_USER_ID` vacío por ahora.

Arranca la web:

```bash
npm run dev
```

Abre http://localhost:3000 → escribe tu correo → te llega un código → entras.

> El servidor de correo gratis de Supabase envía pocos correos por hora. Si no te llega, espera unos minutos y revisa spam.

---

## 5. Tu id de usuario y cerrar registros

1. En Supabase: *Authentication* → *Users* → verás tu correo → copia el **UID**.
2. Pégalo en `.env.local` como `OWNER_USER_ID=...`.
3. *Authentication* → *Sign In / Providers* (o *Settings*) → desactiva **Allow new users to sign up**. Así nadie más puede crear cuenta (además, la app solo deja entrar a `ALLOWED_EMAIL`).

---

## 6. Subir tus CVs

En la app → **CVs** → ponle nombre a cada uno (p. ej. *CV Analítica*, *CV BI*, *CV Chief of Staff*, *CV Operaciones*…) y sube el PDF o pega el texto. Cada CV se vectoriza al subirlo.

Consejos:
- Que cada CV tenga un **enfoque distinto**; si se parecen mucho, los vectores empatan.
- Si un PDF es escaneado (imagen), pega el texto.
- Los archivos PDF **no** se guardan, solo su texto, en tu base privada.

---

## 7. Primera búsqueda (desde tu laptop)

Prueba sin gastar IA ni escribir en la base:

```bash
npm run search -- --dry
```

Búsqueda real (puntúa y llena tu bandeja; tarda 3–8 min la primera vez):

```bash
npm run search
```

Abre la **Bandeja**: verás las ofertas ordenadas por puntaje, con el mejor CV para cada una.

---

## 8. Subir a GitHub (repo **privado**) y programar la búsqueda diaria

```bash
git init -b main
```

```bash
git add -A && git commit -m "Plataforma de búsqueda de empleo"
```

```bash
gh repo create job-search --private --source=. --push
```

Verifica que `.env.local` **no** se subió (está en `.gitignore`):

```bash
git ls-files | grep -i env
```

Debe mostrar solo `.env.example`.

Carga los secretos (lee los valores de tu `.env.local`; nada se imprime):

```bash
bash -c 'set -a; source .env.local; set +a; for k in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY OPENAI_API_KEY OWNER_USER_ID ADZUNA_APP_ID ADZUNA_APP_KEY RAPIDAPI_KEY; do v="${!k}"; [ -n "$v" ] && printf %s "$v" | gh secret set "$k" && echo "✓ $k"; done'
```

*(Opcional)* modelo de OpenAI:

```bash
gh variable set OPENAI_MODEL --body "gpt-4.1-mini"
```

Prueba la Action a mano:

```bash
gh workflow run "Búsqueda diaria de empleo"
```

```bash
gh run watch
```

A partir de ahí corre sola **todos los días a las 7:00 am** (hora CDMX).

---

## 9. Publicar la web en Vercel

1. https://vercel.com/new → *Import* tu repo `job-search` (Framework: Next.js, sin cambiar nada más).
2. **Environment Variables** — agrega SOLO estas:
   | Variable | Valor |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key |
   | `ALLOWED_EMAIL` | tu correo |
   | `OPENAI_API_KEY` | tu llave (para puntuar ofertas que agregas a mano y vectorizar CVs) |
   | `OPENAI_MODEL` | *(opcional)* |

   **No** pongas la `service_role` en Vercel: la web siempre usa tu sesión.
3. **Deploy**. Te da una URL tipo `https://job-search-xxxx.vercel.app`.
4. En Supabase → *Authentication* → *URL Configuration*: pon esa URL en **Site URL** y agrega `https://job-search-xxxx.vercel.app/auth/callback` en **Redirect URLs**.

Cada `git push` vuelve a publicar la web automáticamente.

---

## 10. Instalarla en el celular

- **iPhone (Safari):** abre la URL → botón Compartir → **Agregar a pantalla de inicio**.
- **Android (Chrome):** abre la URL → menú ⋮ → **Instalar app** / *Agregar a pantalla principal*.

Entras con tu correo + código una vez y la sesión se mantiene.

---

## Uso diario

| Pantalla | Para qué |
|---|---|
| **Bandeja** | Ofertas nuevas de cada mañana, de mayor a menor puntaje. **Hace sentido** → pasa a *Por aplicar*. **No** → se descarta y no vuelve. Arriba te avisa si alguna fuente falló o si la búsqueda no corrió. |
| **Seguimiento** | Por aplicar, Aplicada, Entrevista, Oferta (y cerradas plegadas). Marca 🔴 las que cierran en ≤7 días y las aplicadas con 10+ días sin respuesta. |
| **Detalle** | Puntaje por área, por qué encaja, qué te falta, mejor CV, notas, CV que enviaste, fecha límite, descripción completa y link original. |
| **Agregar** | Pega el **link** o el **texto** de una oferta de cualquier portal (OCC, Computrabajo, Indeed, referidos…). Se puntúa y entra a seguimiento. |
| **CVs** | Sube/borra CVs, ve cuál gana más seguido y re-puntúa la bandeja si los cambias. |

---

## Ajustes comunes (`config/search.json`)

- **Más o menos roles / palabras clave:** `roles[].queries` (lo que se busca) y `roles[].title_keywords` (lo que debe tener el título).
- **Idiomas y metas:** `profile.languages` (ajusta tu nivel de inglés real) y `profile.career_goals`. Influyen en el puntaje.
- **Antigüedad:** `search.max_age_days` (7 = solo publicaciones de menos de 7 días).
- **Límite de gasto:** `search.max_new_offers_per_run` (60 por defecto).
- **Apagar un portal:** `search.<portal>.enabled: false` (linkedin, workable, weworkremotely, workingnomads, dynamitejobs, adzuna, jsearch).
- **Más categorías de Dynamite o feeds de WWR:** `search.dynamitejobs.categories`, `search.weworkremotely.feeds`.

Después de editar: `git commit -am "ajuste búsqueda" && git push`.

---

## Costos

| Concepto | Costo |
|---|---|
| Supabase Free (500 MB) | $0 — no se pausa porque la búsqueda diaria lo usa |
| Vercel Hobby | $0 |
| GitHub Actions (repo privado, ~5–10 min/día de 2,000 min/mes) | $0 |
| Adzuna / JSearch (planes gratis) | $0 |
| OpenAI (≈30–60 ofertas/día con modelo económico + vectores) | centavos de dólar al día |

Para controlar gasto: en OpenAI → *Settings* → *Limits* pon un límite mensual.

---

## Privacidad — checklist

- [ ] Repo de GitHub **privado** (`gh repo view --json visibility`).
- [ ] `.env.local` fuera del repo (`git ls-files | grep env` solo muestra `.env.example`).
- [ ] `service_role` solo en `.env.local` y GitHub Secrets; **no** en Vercel.
- [ ] Registros nuevos desactivados en Supabase y `ALLOWED_EMAIL` configurado.
- [ ] La web envía `noindex`: no aparece en buscadores.
- [ ] RLS activo en las 3 tablas (*Table Editor* muestra “RLS enabled”).

---

## Problemas frecuentes

| Síntoma | Causa probable / solución |
|---|---|
| No llega el código | Límite de correos del plan gratis; espera unos minutos. Revisa spam. Revisa que la plantilla tenga `{{ .Token }}`. |
| “Código inválido” | Usaste un código viejo; pide otro. El correo debe ser exactamente `ALLOWED_EMAIL`. |
| Ofertas con “Sube al menos un CV…” | No hay CVs. Súbelos y usa “Volver a puntuar bandeja”. |
| Banner “Fuentes con problemas: linkedin (429)” | LinkedIn limitó peticiones ese día; las otras fuentes siguen. Si pasa seguido, baja `pages_per_query` o quita una ubicación. |
| La Action falla con `OpenAI 401` | Llave mal copiada en GitHub Secrets → vuelve a correr el comando del paso 8. |
| “No pude leer esa página” al agregar | El portal bloquea la lectura automática; pega el texto de la oferta. |
| Quiero cambiar el horario | Edita `cron` en `.github/workflows/daily-search.yml` (está en UTC; CDMX = UTC−6). |

---

## Notas

- La búsqueda en LinkedIn usa sus páginas públicas de empleos con poco volumen y pausas. LinkedIn puede cambiar el formato o bloquear sin aviso; por eso hay más fuentes y la app avisa si una falla.
- El marco de evaluación (pesos, filtros de ubicación/idioma, honestidad en brechas) está adaptado de [ai-job-search](https://github.com/ai-job-search-dev/ai-job-search) (MIT).
- Para adaptar el CV y la carta a una oferta concreta, puedes seguir usando ai-job-search con Codex en tu laptop; anota en el Detalle qué CV enviaste.
