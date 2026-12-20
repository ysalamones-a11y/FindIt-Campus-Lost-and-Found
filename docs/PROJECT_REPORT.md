# FindIt — Campus Lost-and-Found App
## Modules 4 to 7 | Project report template

**Team member A:** [Name / section]

**Team member B:** [Name / section]

**Deployed URL:** [Insert actual URL after deployment]

**Date:** [Insert date]

### 1. Project overview
FindIt is a small web app that lets students report lost or found items, browse posts and discover semantically similar reports. It demonstrates micro-frontends, resilience, managed data, Progressive Web App techniques, AI semantic matching and basic security/privacy practices.

### 2. Architecture

```mermaid
flowchart TD
  U[Student browser] --> S[App shell]
  S --> B[Browse Items module]
  S --> P[Post Item module]
  B --> A[Node API]
  P --> A
  S --> W[Service Worker]
  W --> C[Cache Storage: shell and latest public list]
  P --> Q[IndexedDB: offline post queue]
  Q --> W
  W --> A
  A --> O[Supabase Auth / Google OIDC]
  A --> D[Supabase Postgres: items and rate limiter]
  A --> E[Gemini embedding API]
  E --> A
  D --> V[pgvector cosine similarity]
```

The app shell dynamically imports the current screen. The API validates a signed-in identity before a write; Postgres applies the atomic posting limit and persists records. The API requests semantic embeddings and stores them in pgvector, which returns the highest-scoring matches. The service worker serves cached UI/list data and synchronizes queued writes.

### 3. Module mapping

| Module | Required feature | Implementation |
|---|---|---|
| M4 | Two micro-frontends | `public/modules/browse.js` and `post.js` dynamically loaded in the shell |
| M4 | Rate limiter | Database function uses a transaction advisory lock and event log: five accepted posts per 60 seconds per user, then HTTP 429 |
| M4 | Managed database | Supabase Postgres Free, with row-level security and server-only access |
| M5 | Installable PWA | Manifest, standalone mode and app icons |
| M5 | Offline browsing | Service worker pre-caches shell and stores most recent successful public item list |
| M5 | Offline posting | IndexedDB durable outbox, Background Sync, reconnect/open-app fallback, idempotent IDs |
| M6 | Smart matching | Gemini 768-dimensional embeddings, pgvector cosine-distance ranking |
| M6 | Best matches | Up to five ranked results with score; keyword fallback if AI unavailable |
| M7 | Sign-in | Google OIDC via Supabase Auth and PKCE; server-validated user |
| M7 | CSP | Same-origin scripts/styles/connections; no inline scripts, no framing |
| M7 | Privacy | Consent before sharing; contact endpoint for authenticated users; ownership-enforced deletion |
| Optional | Circuit breaker | Stops embedding requests for 60 seconds after two failures per server instance, with keyword fallback |

### 4. Team and roles (proposed, not a claim of completed student contributions)

| Member | Proposed responsibilities | Actual contributions / commits |
|---|---|---|
| A | App shell, Browse Items, database, PWA/offline | [Complete after working on project] |
| B | Post Item, rate limiter, semantic matching, sign-in/security/privacy | [Complete after working on project] |

Both members must contribute code and be able to explain the whole system. Review, modify and test this starter implementation, keep a record of your actual contributions, and adjust roles to reflect work performed.

### 5. Design trade-off
The micro-frontends are independent ES modules in a single deployment instead of separately deployed services. This reduces cost and configuration complexity but sacrifices independent release cycles. The public list is cached so browsing works offline, while contact details are fetched separately to reduce privacy exposure. Offline submission depends on a previously authenticated identity and later reconnection.

### 6. Test evidence

Local automated backend tests: passed in demo mode (rate limit, validation, access control, deletion, idempotency, sample search, CSP). Actual browser/PWA, managed database, Google sign-in, real embeddings, and live deployment are pending verification by the team. Record your screenshots, test dates, actual outcomes and deployment URL using the checklist in DEMO.md. Do not report untested features as passed.

### 7. Limitations and future improvements
Push notifications, on-device face blurring and passkeys are not implemented. The optional circuit breaker is implemented per process. A future campus release should add moderation, institutional account restrictions, retention rules, search quotas and a more comprehensive privacy/security review.
