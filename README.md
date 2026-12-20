# FindIt — Campus Lost-and-Found

A small, mobile-friendly web app implementing the Modules 4–7 project brief. It has two independently loaded frontend modules, a Node API, Supabase/Postgres and pgvector, Google OIDC through Supabase Auth, a service worker and an IndexedDB posting queue. Gemini provides real AI text embeddings in configured mode. A local sample-data mode can run without accounts or dependencies.

## 1. Run immediately on your computer (local demo)

1. Install Node.js **22 LTS or later** (https://nodejs.org/).
2. Extract the ZIP. Open its `findit` folder in VS Code or a terminal.
3. Run:

```sh
npm run demo
```

4. Open **http://localhost:3000** in Chrome or Edge. Do not open `index.html` directly.
5. Choose **Demo sign-in**, browse the six fictional posts and try the query `black foldable umbrella`.

No npm packages are required. Demo data is in server memory and resets when the server restarts; demo login is not Google, and demo concept vectors are hand-built, not a pretrained AI model. This mode is only for development, not submission as proof of the managed database/OIDC/AI requirements. It is disabled on Vercel.

Run the automated local API tests with `npm test`.

## 2. Configure the real app (free-tier services)

The production configuration requires your own accounts and credentials; none are included. Free allowances and eligibility can change. Do not enable paid billing for this class project.

### A. Supabase database and authentication

1. Create a Free project at https://supabase.com/dashboard.
2. Open **SQL Editor**, paste the entire `supabase/schema.sql`, and run it once. It creates the tables, pgvector extension, rate-limit and vector-search functions, and permissions. The API uses a server-side service-role key; anonymous/authenticated database access is deliberately revoked.
3. Under project API settings, copy the project URL, legacy `anon` key and legacy `service_role` key (use these JWT keys for this sample). Do not expose the service-role key or commit it.
4. Under Authentication → URL Configuration, set Site URL to `http://localhost:3000` for development. Add the exact redirect URL:
   `http://localhost:3000/api/index?action=callback`
   If the dashboard does not accept an exact query-bearing entry, use `http://localhost:3000/api/index` and test the redirect, or use a narrowly scoped development wildcard `http://localhost:3000/api/index**`.
5. In Google Cloud Console (https://console.cloud.google.com/), configure Google Auth Platform: consent screen/branding, audience, and a Web application OAuth client. For testing, add the Google accounts that will demonstrate the project as test users. Under authorized redirect URIs, add `https://YOUR_PROJECT.supabase.co/auth/v1/callback` exactly as shown in Supabase's Google provider setup. Set the authorized JavaScript origin if prompted (localhost and your deployed site). Copy client ID and secret to Supabase Authentication → Sign In / Providers → Google and enable it.
6. Google auth is authorization code + PKCE through the Supabase service. The API exchanges the returned code and stores access/refresh tokens in HTTP-only SameSite cookies. HTTPS is required for secure production cookies and service workers.

Official guide: https://supabase.com/docs/guides/auth/social-sign-in/auth-google

### B. Gemini AI embeddings

1. Open https://aistudio.google.com/apikey and create a key under a project eligible for the Gemini API free tier. Confirm the selected model remains available on the free tier in your region. Do not enable billing.
2. The API uses `gemini-embedding-001`, `SEMANTIC_SIMILARITY`, 768 dimensions. Only item title, category and description (or search query) are sent to the provider, never the separate contact field or account identity. Do not enter real sensitive student information in a demo.
3. pgvector ranks items by cosine similarity and returns up to five. The fallback is keyword search, clearly labeled when used. Posts are still stored when embedding fails. To backfill missing embeddings after recovery, run `node --env-file=.env scripts/reindex.mjs` from the project folder.

Official pricing: https://ai.google.dev/gemini-api/docs/pricing

### C. Run with your real credentials

Copy `.env.example` to `.env` (on Windows PowerShell: `Copy-Item .env.example .env`; macOS/Linux: `cp .env.example .env`). Replace every placeholder:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=your_legacy_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_legacy_service_role_key
GEMINI_API_KEY=your_key
APP_ORIGIN=http://localhost:3000
```

Run `npm start`. Open the same localhost URL. Sign in with Google and create at least five fictional posts. There are no production seed rows by default because each post requires a real authenticated owner. Example data appears in `docs/DEMO.md`.

## 3. Deploy for free on Vercel Hobby (personal, non-commercial class demo)

1. Create a personal GitHub repository. Upload the contents of `findit` (including hidden config templates, never `.env`).
2. Import the repository into https://vercel.com/new. Use Framework Preset **Other**, root directory `./`, output directory `public`, Node 22.x. The included `vercel.json` defines output and security headers. No build step or package dependencies are required.
3. Add the four Supabase/Gemini environment variables above. Add `APP_ORIGIN=https://YOUR-PROJECT.vercel.app` (no trailing slash) using the actual deployment hostname. Deploy/redeploy after configuring this value. Do not deploy the demo flag.
4. In Supabase Authentication → URL Configuration set the deployed Site URL and add the deployed callback URL `https://YOUR-PROJECT.vercel.app/api/index?action=callback`. If needed, use the narrowly scoped `https://YOUR-PROJECT.vercel.app/api/index**` allowlist entry. Google Cloud's OAuth callback remains the Supabase callback, not Vercel. Add the deployed origin if required.
5. Open the deployed URL in Chrome/Edge and run every check in `docs/DEMO.md`. Use the production hostname, not a changing preview deployment URL.

Vercel Hobby is for personal non-commercial use and subject to quotas: https://vercel.com/docs/limits/fair-use-guidelines. Supabase Free includes a limited hosted database: https://supabase.com/pricing. The project brief requires free hosting and database use; no paid services are necessary within applicable allowances.

## 4. File map

```
public/index.html           App shell
public/app.js               Navigation, session, install and queue status
public/modules/browse.js    Browse Items micro-frontend
public/modules/post.js      Post Item micro-frontend
public/style.css            Responsive visual design
public/sw.js                Service Worker (cache, Background Sync)
public/queue.js             IndexedDB durable queue shared by app and worker
public/manifest.webmanifest Installable PWA metadata
api/index.js                API, OAuth, validation, authorization
lib/matching.mjs            AI embeddings, fallback and circuit breaker
lib/demo.mjs                Fictional local dataset and demo rate limiter
supabase/schema.sql         Managed DB, pgvector and atomic rate limiter
scripts/reindex.mjs         Backfill missing AI vectors
server.mjs                  Local development HTTP server
vercel.json                 Free-hosting configuration and CSP
 tests/api.test.mjs         Automated backend checks
 docs/PROJECT_REPORT.md     Editable report / architecture / team roles
 docs/DEMO.md               Setup data and step-by-step assessment checklist
```

## 5. Important limitations and privacy

- Backend automated tests passed locally (demo mode). Browser automation could not run in the authoring environment because Chromium blocked localhost navigation; PWA install, offline caching and actual Background Sync need verification on your computer. Supabase, real Google login, Gemini, and Vercel deployment are not live-tested because no accounts/credentials were supplied.
- Background Sync support differs across browsers. Chrome/Edge are recommended; the app also retries on reconnect, opening the app, and once a minute while it is open. Sign in before going offline; a first-ever offline visit cannot work. Allow the initial page load and service worker activation to finish before testing. Queued contact details remain in IndexedDB on the device until sent or discarded; never use a shared device for sensitive data.
- Contact is not in the public cached list; it is separately fetched for signed-in users. Public cached descriptions can persist on offline devices until their next successful list refresh. Deleting a server post cannot remotely erase existing offline copies. This student prototype is not a production institutional directory; there is no campus-domain restriction, moderation, or guaranteed retention policy. Use fictional data.
- A failed embedding can leave a post unindexed; use the backfill script. Vector scores are similarity measures, not a probability of ownership. The circuit breaker is per server instance and resets on a cold start. Public search is subject to the AI provider quota; for a larger deployment add a shared search quota and moderation. Browse and keyword fallback currently consider up to 200 latest posts; pgvector searches all indexed rows.
- The two micro-frontends are separate dynamically imported ES modules with separate mount functions, sharing one deployment and API. They are not separately hosted builds; this trade-off keeps the coursework small. Optional push notifications, image face blurring, and passkeys are not included.
