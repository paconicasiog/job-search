# Mi búsqueda de empleo

Búsqueda diaria automática (CDMX · México · remoto LATAM), puntaje con IA contra tus CVs vectorizados, bandeja para decidir y seguimiento de postulaciones desde celular y laptop.

**Stack:** Next.js 15 · Supabase (Postgres + pgvector + Auth) · OpenAI · GitHub Actions · Vercel.

👉 Instrucciones paso a paso en **[GUIA.md](GUIA.md)**.

```bash
npm install
npm run dev              # web en http://localhost:3000
npm run search -- --dry  # prueba de búsqueda sin IA ni base de datos
npm run search           # búsqueda real
```
