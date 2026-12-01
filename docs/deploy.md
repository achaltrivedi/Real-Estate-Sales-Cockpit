# Deploying the demo

| Part | Host | Root directory |
| --- | --- | --- |
| Engine (`apps/api`) | Render (web service, `render.yaml`) | repo root |
| Website (`apps/web`) | Vercel project 1 | `apps/web` |
| Dashboard (`apps/dashboard`) | Vercel project 2 | `apps/dashboard` |

Deploy the engine first: both Vercel projects need its URL.

## 1. Engine on Render

1. Render → **New → Blueprint** → this repository. It reads `render.yaml`.
2. Fill `CORS_ORIGINS` once the website has a URL (step 2), e.g. `https://azure-crest.vercel.app`. Add the custom
   domain too if there is one; there are no wildcards, so Vercel preview URLs are not allowed unless listed.
3. Check `https://<service>.onrender.com/health` returns `{"ok":true,...}`.
4. Copy the generated `STAFF_API_TOKEN` (Environment tab) for the dashboard.

Notes:
- The free plan sleeps after 15 minutes idle; the first visitor then waits ~30-60 s for prices, plans and the 3D
  explorer data. Before a demo or a launch post, open `/health` once, or use the Starter plan (always on).
- The in-memory store resets on every restart and deploy (leads from the chat disappear). For persistent leads set
  `DATA_DRIVER=postgres` and `DATABASE_URL` (see `.env.example`), then run the migrations and seed once.
- The API has no rate limiting; keep `LLM_PROVIDER=mock` while the demo is public.

## 2. Website on Vercel

1. **Add New → Project** → this repository. Root Directory: `apps/web`. Framework: Next.js (detected).
   Leave "Include files outside the root directory" on (the app imports `packages/*`).
2. Environment variables (Production and Preview):
   - `NEXT_PUBLIC_API_URL` = `https://<service>.onrender.com`
   - `NEXT_PUBLIC_DEFAULT_PROJECT_ID` = `prj_azure_crest`
   - optional `NEXT_PUBLIC_SITE_URL` = the custom domain, for link previews (defaults to the Vercel production URL)
3. Deploy, then put its URL into the engine's `CORS_ORIGINS` (Render redeploys on save).

`NEXT_PUBLIC_*` values are baked in at build time: redeploy the website after changing them.

## 3. Dashboard on Vercel

1. A second project from the same repository. Root Directory: `apps/dashboard`.
2. Environment variables (server-side only, never sent to the browser):
   - `API_URL` = `https://<service>.onrender.com`
   - `STAFF_API_TOKEN` = the value Render generated
   - `DASHBOARD_PASSWORD` = the team password (required; empty means no sign-in)
   - `DEFAULT_PROJECT_ID` = `prj_azure_crest`
3. The live feed (`/api/stream`) is a long-lived function; Vercel ends it at the plan's time limit and the browser
   reconnects by itself.

## Checks after deploying

- Website: home loads, prices and plans appear (engine awake), the chat replies, `/ar` is right-to-left.
- Dashboard: sign in, the lead from the chat test appears live.
- Link preview: paste the website URL into a social post composer and check the image and title.
