# FITVERSE architecture

How the system fits together, and why each choice was made. Tables are in [schema.md](schema.md). What is built and what is not is in [roadmap.md](roadmap.md).

## Shape of the system

```mermaid
flowchart LR
  subgraph Clients
    M[User app<br/>Expo, iOS and Android]
    O[Gym owner dashboard<br/>web]
    A[Admin dashboard<br/>web]
  end
  subgraph Backend
    API[REST API /v1<br/>Fastify, TypeScript]
    J[Scheduled jobs]
  end
  DB[(PostgreSQL<br/>PostGIS, pg_trgm)]
  R[(Redis<br/>planned)]
  M & O & A --> API
  API --> DB
  J --> DB
  API -.-> R
  API -.-> P[Payment providers]
  API -.-> AI[AI provider]
  API -.-> S[Image storage]
  J -.-> N[Push notifications]
```

Dotted lines are planned or need credentials. One API serves all three clients, and a person's roles decide what they can reach.

## Technology choices

| Part | Choice | Why |
|---|---|---|
| User app | React Native with Expo | One codebase for iOS and Android, and the same language as the backend. Flutter would work as well, but it would add a second language and share no types. |
| Dashboards | React with Vite | They sit behind a login, so they need no server rendering or search indexing. |
| API | Node and TypeScript, with Fastify and Zod | The brief allowed NestJS or an equivalent. Fastify gives the same module boundaries with less code. One Zod schema validates each request and also produces its API documentation. |
| Database | PostgreSQL with PostGIS and `pg_trgm` | PostGIS answers "gyms within 5 km" from an index. `pg_trgm` catches near-duplicate gym names. |
| SQL | Handwritten SQL and plain migration files | The important queries use PostGIS, row locks and date windows, which ORMs handle poorly. |
| Local database | PGlite, which is PostgreSQL compiled to run inside Node | This computer has no Docker or PostgreSQL. PGlite runs the same migrations and SQL. Setting `DATABASE_URL` switches to a real server with no code change. |
| Redis | Not used yet | One API process does not need it. It is needed for shared rate limits once there is more than one process, and it can cache leaderboards. |

## Backend layout

```
backend/
  migrations/   numbered SQL files, applied once, checked by hash
  seeds/        reference data (real) and sample data (invented, flagged)
  src/
    lib/        database, routes, errors, security, time
    domain/     rules with no web code: matching, Passport, points, territory
    modules/    HTTP routes, one file per area
    providers/  payment interface and implementations
  test/         end-to-end workflow tests
```

Rules live in `domain/`. A route checks the request, calls the domain, and returns the result. That keeps each module separate and lets jobs reuse the same rules.

## API conventions

- Every path starts with `/v1`. Breaking changes get a new version.
- Money is a whole number of minor units plus a currency code: Rs 8,900 is `890000` and `PKR`. No floating point.
- Times are UTC in ISO 8601. "Today" always means today in the person's or gym's own city.
- Distances are metres and weights are kilograms. Clients convert for display.
- Errors look like `{ "error": { "code": "visit_limit_reached", "message": "..." } }`. Clients act on `code`, never on `message`.
- `GET /openapi.json` describes every route, built from the same schemas that validate requests.

### Main route groups

| Group | Examples | Who |
|---|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Anyone |
| Me | `GET /me`, `PATCH /me`, `PUT /me/preferences`, `PUT /me/privacy` | Signed in |
| Gyms | `GET /gyms`, `/gyms/recommended`, `/gyms/:id`, `POST /gyms/:id/reviews` | Signed in |
| Passport | `GET /passport/plans`, `POST /passport/subscribe`, `/passport/code` | Signed in |
| Workouts | `GET /exercises`, `/routines`, `POST /workouts`, `/workouts/:id/finish` | Signed in |
| Game | `GET /zones`, `POST /zones/:id/act`, `GET /leaderboards` | Signed in |
| Owner | `PUT /owner/gyms/:id/hours`, `POST /owner/gyms/:id/scan`, `GET /owner/gyms/:id/earnings` | Gym staff |
| Admin | `POST /admin/gyms/:id/decision`, `PUT /admin/passport/partners/:gymId`, `GET /admin/analytics` | Admins |
| Webhooks | `POST /webhooks/payments/:provider` | Payment providers |

## Main user journeys

**Find a gym.** Register, set budget, distance, hours and equipment, then ask for recommendations. Each result has a score and the reasons for and against it.

**Use Gym Passport.** Choose a plan and pay. The provider's signed webhook activates the subscription; the client cannot. The app then shows a code that changes every 30 seconds, and staff scan it.

```mermaid
sequenceDiagram
  participant U as Member app
  participant S as Gym staff
  participant API
  participant DB
  U->>API: POST /passport/code
  API-->>U: signed code, valid 30 s
  S->>API: POST /owner/gyms/:id/scan
  API->>API: check signature and expiry
  API->>DB: lock subscription row
  API->>DB: check plan, visits, hours, access, partner limits
  API->>DB: write check-in, use a visit, record gym earning, award points
  API-->>S: accepted, or one clear reason why not
```

**Train and play.** Start a workout, log sets, finish. The server works out records, points and charge. Charge is spent claiming, attacking or defending zones.

**Run a gym.** Register or claim a gym, wait for approval, then manage hours, prices, equipment and staff, scan members and see earnings.

**Run the platform.** Approve gyms and claims, set partner terms and plans, watch flagged activity, read analytics. Every change is written to the audit log.

## Screens

**User app.** A short setup on first launch, then six tabs. Everything else opens from the grid button at the top.

| Tab | Screens |
|---|---|
| Home | Today's plan, the week, streak, Passport shortcut |
| Discover | Map and list, filters, gym page, reviews, recommendations |
| Workout | Routines, live workout, summary, exercise library, records |
| FUEL | Day log, food finder, insights, goals |
| Community | Feed, challenges, groups, territory map, rankings |
| Profile | Your plan, setup answers, Passport, privacy, devices, rewards |

**Gym owner dashboard.** Today (visits and head count), Scan, Gym profile, Hours and prices, Staff, Earnings.

**Admin dashboard.** Overview, Gyms to approve, Claims and corrections, Passport plans, Partners, Payouts, People, Flags, Settings, Audit log.

The prototype shows the user app screens. The dashboards have an API but no screens yet.

## Rules worth knowing

### Gym matching
Scores run from 0 to 99, from budget, distance, equipment, crowd at the person's usual hour, access, rating, and Passport membership. The rules are fixed and explainable, so every score comes with its reasons. A learned model can replace it once there is real usage to learn from.

### Food and body data
Food values come from USDA FoodData Central, copied by `tools/foods.mjs`. A value USDA does not give stays empty. Foods people type in are marked as unverified and are visible only to them.

Targets use the Mifflin-St Jeor formula and always list their assumptions. Without body numbers, people see the general 2,000 kcal guide instead. Calories are never cut for anyone under 18 or already light for their height. Weekly patterns need three full days, and a nutrient is judged only when at least 80% of the calories came from foods that list it.

Body numbers, allergies and food rules are optional. The API refuses them without consent, and withdrawing consent deletes them.

### Crowd levels
Each reading is labelled, and the label is never hidden:

| Label | Meaning |
|---|---|
| `live` | Staff or an access system reported a head count in the last 20 minutes |
| `estimated` | Worked out from recent app check-ins, which miss anyone who does not use FITVERSE |
| `historical` | Typical for this weekday and hour, over the last eight weeks |
| `unavailable` | Not enough information, and no number is given |

### Passport safety
A code is signed by the server, lasts 30 seconds and works once. A check-in locks the subscription row, so two scans at the same moment cannot both spend the last visit. A unique index stops a code being used twice and stops two Passport visits to one gym in a day.

### What a gym earns
A gym is paid per visit, per month, or by revenue share. A revenue share takes the gym's percentage of what the member paid and divides it by the visits that payment bought. With a 60% share, one visit on a Rs 8,900 plan with 18 visits earns Rs 296.66.

### Points and fairness
Points reward finishing, consistency and personal improvement. Nothing is awarded for the weight itself, so a beginner can match an expert. Points stop at a daily cap. Each award is one row in a ledger with a unique source, so a retry cannot pay twice. Workouts that are impossibly fast, or that overlap another one, earn nothing and are flagged for review.

### Territory
Cities are divided into hexagons about 470 m from centre to corner. A zone belongs to a crew, or to a person with no crew. A side can act only next to its own zones, on a zone holding a gym where it checked in recently, or on any empty zone when it owns none. Physical visits help but are never required. Zone data never includes anyone's location or the time they were somewhere.

## Security

- Passwords are hashed with scrypt and a random salt.
- Access tokens last 15 minutes. Refresh tokens are stored only as hashes and change on every use. Reusing an old one signs out that whole session family.
- Every request reloads the person's status and roles, so suspending an account works immediately.
- Every request body, query and path value is validated, and all SQL values are parameters.
- Rate limits apply to everything, with tighter ones on sign-in.
- Webhooks need a valid signature, and the amount and currency must match what was charged.
- Gender, birth date, email, phone and home location never appear in another person's view.
- Secrets come from environment variables. In production the server will not start with a missing or default secret, or with the sandbox payment provider turned on.

## How it is tested

- **End to end.** 49 tests send HTTP requests to the whole app on a real database, covering each journey above and the ways it should be refused. They also check that every private route refuses a visitor, and that every admin route refuses a normal user.
- **Two drivers.** The same 49 run on the local database and through the driver production uses.
- **Same-moment requests.** The local database handles one transaction at a time, so it cannot show races. A separate check on PostgreSQL 17 sends payments, scans, zone moves and finishes at the same instant.

Not tested yet: PostGIS on a full PostgreSQL server, heavy load, and any real payment provider.

## Going international

Country, currency, city and time zone are data. Adding a country means adding rows for the country, its cities and its Passport plans. Payment providers are chosen per country. Text shown to people comes from the client's translations, keyed by error `code`; English and Urdu come first.

## External services

Nothing here is connected. Each needs an account that only you can open.

| Service | For | You need to provide |
|---|---|---|
| Hosting with PostgreSQL and PostGIS | Running the API | Provider and budget |
| Payment provider for Pakistan, such as JazzCash, Easypaisa or a card gateway | Passport payments | Merchant account and keys |
| AI provider | Coach | API key and a monthly spending limit |
| Map tiles, such as Mapbox or Google Maps | Maps in the app | API key |
| Image storage | Photos | Bucket and keys |
| Apple Developer and Google Play | Publishing, push, health data | Paid developer accounts |
| Email or SMS sender | Verifying accounts, resetting passwords | Account and sender name |

## Decisions that are yours

The code has settings for these and sample values for development. None is a recommendation.

1. Passport prices, visit limits and which gyms each plan includes.
2. What gyms are paid: per visit, a monthly rate, or a share of revenue.
3. Refund and cancellation rules.
4. The minimum age to register. The code uses 16 for now.
5. What points are worth when redeemed.
