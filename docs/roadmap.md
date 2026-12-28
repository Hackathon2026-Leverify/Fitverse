# FITVERSE roadmap

Status on 28 December 2026. This is the list of what is finished and what is not.

## Stages

| Stage | What it delivers | Status |
|---|---|---|
| 1. Planning | Architecture, database, journeys, roadmap | Done |
| 2. Design | Interactive prototype with the FITVERSE identity | Done |
| 3. Core backend | Accounts, gyms, Passport, workouts, territory, setup, nutrition, owner and admin API | Done, not deployed |
| 4. User app | iOS and Android app on the core API | Next |
| 5. Dashboards | Gym owner and admin web apps | Not started |
| 6. Payments and launch basics | A real payment provider, email or SMS, image storage, hosting | Needs accounts from you |
| 7. Community | Friends, feed, challenges, reporting | Not started |
| 8. Trainers and rewards | Profiles, booking, redemption, partners | Not started |
| 9. Coach and devices | AI provider, Apple Health, Health Connect | Not started |
| 10. Launch | Security review, load test, store release, pilot in Lahore | Not started |

Stages 4 and 5 can run at the same time. Stage 6 should start early, because merchant accounts take time to approve.

## Core backend in detail

| Area | Works and is tested | Not built |
|---|---|---|
| Accounts | Register, sign in, rotating sessions, profile, preferences, privacy | Email or phone verification, password reset, social sign-in, deleting your own account, exporting your data |
| Gyms | Search, filters, ranked recommendations with reasons, labelled crowd levels, suggestions, corrections, claims, reviews, favourites | Photos |
| Passport | Plans, payment flow, 30-second codes, check-in rules, cancelling, gym earnings | A real payment provider, automatic renewal, refunds |
| Training | Exercise library, routines, logging that survives retries, records, points, streaks, review of suspicious workouts | Scheduling, progress photos |
| Setup | Saved progress, answers linked to the account, consent for body numbers and food restrictions, deletion on withdrawal | Screens connected to the API |
| Nutrition | Food search, own foods, daily log, water, targets with their assumptions, weekly patterns | A full copy of the USDA database, barcode scanning, local packaged foods |
| Territory | Claim, attack, reinforce, crews, rankings | Seasons, badges, challenges |
| Gym owners | Registration, profile, hours, prices, staff roles, scanning, head counts, earnings | Own memberships, bookings, promotions |
| Admin | Approvals, plans, partner terms, payouts, users, flags, settings, analytics, audit log | Complaints, content reports |

Three limits to know about:

- **Payouts are records only.** The software works out what each gym is owed. A person still sends the money.
- **Paying twice is held, not refunded.** It appears in the audit log as `payment.needs_refund`, until you decide the refund rules.
- **Women-only access relies on what people say in their profile.** Front-desk staff remain the real check.

## Before real users

These are required, whatever else is built.

1. Email or phone verification, and password reset.
2. Account deletion. Apple and Google both require it.
3. A real payment provider, tested with its own test accounts.
4. PostgreSQL with PostGIS on a server, with backups that have been restored at least once.
5. An independent security review.
6. Terms, a privacy policy and refund rules, checked by a lawyer in Pakistan.
7. Real gyms with signed terms. The 14 gyms in the sample data are invented.

## Prototype gaps

- It is not connected to the backend. Setup answers and food logs stay in the browser that made them.
- The food list holds 72 everyday foods. Other foods can be added by hand.
- Plans, insights and food suggestions follow fixed rules. No AI provider is connected.
- Listed gyms are samples in Lahore, whatever city somebody enters.
- Urdu, a light theme, other body measurements and progress photos are not built.
