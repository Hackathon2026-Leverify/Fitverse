# FITVERSE database

PostgreSQL with PostGIS (locations) and `pg_trgm` (similar names). The SQL in [`backend/migrations`](../backend/migrations) is the source of truth. This page explains it.

The schema covers the whole product so later modules do not force a redesign. Tables marked **no API yet** exist, but nothing reads or writes them.

## Conventions

- Primary keys are random UUIDs, except short codes (`PK`, `lahore`, `bench`) for reference data.
- Money is `bigint` minor units with a `char(3)` currency beside it.
- Times are `timestamptz`. A `local_date` column holds the calendar day in the person's or gym's city, because daily limits depend on it.
- Locations are `geography(Point,4326)`, so distances come out in metres.
- Allowed values are `check` constraints, which are easier to extend than database enums.
- `is_sample` marks invented rows.

## How the core tables connect

```mermaid
erDiagram
  countries ||--o{ cities : has
  cities ||--o{ gyms : contains
  cities ||--o{ users : "home of"
  users ||--o| user_preferences : sets
  users ||--o{ gym_staff : "works as"
  gyms ||--o{ gym_staff : employs
  gyms ||--o{ gym_hours : opens
  gyms ||--o| passport_partners : "may join"
  passport_plans ||--o{ subscriptions : "bought as"
  users ||--o{ subscriptions : holds
  subscriptions ||--o{ checkins : "pays for"
  gyms ||--o{ checkins : receives
  checkins ||--o| gym_earnings : earns
  gym_payouts ||--o{ gym_earnings : settles
  users ||--o{ workouts : logs
  workouts ||--o{ workout_sets : contains
  exercises ||--o{ workout_sets : "done as"
  users ||--o{ points_ledger : earns
  zones ||--o| zone_ownership : "held through"
  zones ||--o{ zone_events : records
```

## People and access

| Table | Holds |
|---|---|
| `countries`, `cities` | Currency, language, units, time zone, map centre and radius |
| `users` | Account, home city, status. Email is unique and lower case |
| `user_roles` | `admin` and `trainer`. Gym roles are in `gym_staff` |
| `refresh_tokens` | Hashes only, grouped in families so reuse of an old token can end the session |
| `user_preferences` | Budget, distance, hours, equipment, home point. Private |
| `privacy_settings` | Everything starts private |
| `app_config` | Settings an admin can change without a release |
| `audit_logs` | Who did what. A trigger blocks edits and deletes |

## Gyms

| Table | Holds |
|---|---|
| `gyms` | Profile, location, status, and where the record came from |
| `gym_hours` | Sessions by weekday, each mixed, women only or men only. A session past midnight is two rows |
| `gym_prices` | Day, week and month prices |
| `gym_equipment`, `gym_facilities` | Links to `equipment_types` and `facility_types` |
| `gym_staff` | `owner`, `manager` or `reception` at one gym |
| `gym_claims`, `gym_change_requests` | Ownership claims and suggested corrections, waiting for an admin |
| `gym_reviews` | One per person per gym. `verified_visit` needs a real check-in |
| `gym_favorites` | Saved gyms |
| `occupancy_reports` | Head counts from staff. The only source of a `live` crowd level |
| `gym_photos` | No API yet |

## Passport and money

| Table | Holds |
|---|---|
| `passport_plans` | Price, visits and tier, per country |
| `passport_partners` | What each gym is paid, its tier and its daily limit |
| `subscriptions` | One active per person, enforced by an index |
| `checkins` | Every visit. Code reuse and a second Passport visit in a day are blocked by indexes |
| `payments`, `payment_events` | Charges, and each provider message once |
| `gym_earnings`, `gym_payouts` | What each visit or month earned, grouped into payouts |
| `gym_membership_plans`, `gym_memberships`, `bookings` | No API yet |
| `trainers`, `trainer_certifications`, `trainer_gyms`, `trainer_availability`, `trainer_reviews` | No API yet |

A payout row records that a gym was paid. The software does not move money.

## Training

| Table | Holds |
|---|---|
| `exercises` | Library, with how each is loaded: bar, dumbbell, stack, bodyweight, time or distance |
| `routines`, `routine_exercises` | Built-in plans, and ones people make |
| `workouts`, `workout_sets` | Each carries an id made by the app, so retries after losing signal never duplicate |
| `personal_records` | Best estimated one-rep max, reps, distance or duration |
| `body_measurements` | Weight over time, stored only with consent |
| `scheduled_workouts`, `progress_photos` | No API yet |

## Points and territory

| Table | Holds |
|---|---|
| `points_ledger` | One row per award, unique by person, kind and source |
| `point_balances` | Running totals, changed only along with the ledger |
| `streaks` | Rest days do not break a streak |
| `activity_flags` | Suspicious workouts for an admin to review |
| `crews`, `crew_members` | One crew per person |
| `zones` | A hexagon, created the first time somebody acts on it |
| `zone_ownership`, `zone_events` | Who holds it now, and what happened |
| `leaderboard_snapshots`, `challenges`, `challenge_participants`, `badges`, `user_badges` | No API yet |

## Setup answers and nutrition

| Table | Holds |
|---|---|
| `onboarding_progress` | The step somebody reached and their unfinished answers |
| `fitness_profiles` | Goals, experience, training and eating habits |
| `consents` | When somebody agreed to store body numbers or food restrictions, to which notice, and when they withdrew |
| `food_restrictions` | Allergies and food rules, stored only with consent |
| `foods` | USDA values per 100 g, and foods people typed in. Typed foods are never verified and only their owner sees them |
| `food_logs`, `water_logs` | What was eaten and drunk, by local day |
| `nutrition_targets` | A target somebody set. Without one, the estimate is worked out on request |

Withdrawing consent deletes the data it covered. Deleting an account deletes everything here.

## Community, rewards, devices and Coach

All designed, all **no API yet**: `friendships`, `follows`, `blocks`, `groups`, `group_members`, `posts`, `post_reactions`, `post_comments`, `reports`, `complaints`, `notifications`, `push_tokens`, `partners`, `promotions`, `rewards`, `redemptions`, `device_connections`, `activity_records`, `coach_conversations`, `coach_messages`.

In `foods`, a nutrient the source does not give is empty, never a guess.

## Changing the schema

Add a new numbered file. Never edit one that has run on a shared database: the runner stores a hash of each file and refuses to continue if one has changed.
