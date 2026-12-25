-- Payments, memberships, Gym Passport, check-ins, trainers and bookings.
create table payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  provider text not null,
  provider_ref text,
  purpose text not null check (purpose in ('passport','gym_membership','trainer_booking','gym_booking','premium')),
  subject_id uuid not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  status text not null default 'pending' check (status in ('pending','succeeded','failed','refunded')),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (user_id, idempotency_key),
  unique (provider, provider_ref)
);
create index on payments (status, settled_at);
create index on payments (purpose, subject_id);
create table payment_events (
  provider text not null,
  event_id text not null,
  payment_id uuid references payments,
  kind text not null,
  outcome text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create table gym_membership_plans (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  name text not null, price_minor bigint not null check (price_minor >= 0), currency char(3) not null,
  period_days integer not null check (period_days > 0), active boolean not null default true
);
create index on gym_membership_plans (gym_id);
create table gym_memberships (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references gym_membership_plans,
  user_id uuid not null references users,
  status text not null default 'pending' check (status in ('pending','active','cancelled','expired')),
  starts_at timestamptz, ends_at timestamptz,
  created_at timestamptz not null default now()
);
create index on gym_memberships (user_id);

create table passport_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  country_code char(2) not null references countries,
  name text not null,
  description text not null default '',
  tier smallint not null check (tier between 1 and 9), -- a plan opens every partner gym at or below its tier
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null,
  visits_per_period integer not null check (visits_per_period > 0),
  max_visits_per_day smallint not null default 1 check (max_visits_per_day > 0),
  period_days smallint not null default 30 check (period_days > 0),
  active boolean not null default true,
  is_sample boolean not null default false,
  unique (country_code, code)
);
create table passport_partners (
  gym_id uuid primary key references gyms on delete cascade,
  status text not null default 'proposed' check (status in ('proposed','active','paused','ended')),
  tier smallint not null check (tier between 1 and 9),
  payout_kind text not null check (payout_kind in ('per_visit','monthly','revenue_share')),
  payout_minor bigint check (payout_minor >= 0),
  revenue_share_bp integer check (revenue_share_bp between 0 and 10000), -- basis points: 2500 is 25%
  currency char(3) not null,
  daily_visit_limit integer check (daily_visit_limit > 0),
  requires_booking boolean not null default false,
  approved_by uuid references users, approved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((payout_kind = 'revenue_share' and revenue_share_bp is not null) or (payout_kind <> 'revenue_share' and payout_minor is not null))
);
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  plan_id uuid not null references passport_plans,
  status text not null default 'pending' check (status in ('pending','active','expired','abandoned')),
  period_start timestamptz, period_end timestamptz,
  visits_allowed integer not null,
  visits_used integer not null default 0,
  auto_renew boolean not null default true,
  created_at timestamptz not null default now(),
  check (visits_used between 0 and visits_allowed),
  check (status not in ('active','expired') or (period_start is not null and period_end > period_start))
);
create unique index subscriptions_one_active on subscriptions (user_id) where status = 'active';
create index on subscriptions (status, period_end);

create table checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  gym_id uuid not null references gyms,
  subscription_id uuid references subscriptions,
  code_id uuid unique, -- the scanned code; unique, so a code works once
  method text not null check (method in ('passport','membership','staff')),
  scanned_by uuid references users,
  at timestamptz not null default now(),
  local_date date not null, -- in the gym's city
  left_at timestamptz
);
create unique index checkins_one_passport_visit on checkins (user_id, gym_id, local_date) where method = 'passport';
create index on checkins (gym_id, at desc);
create index on checkins (user_id, at desc);

create table gym_payouts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms,
  period_start date not null, period_end date not null,
  amount_minor bigint not null, currency char(3) not null,
  status text not null default 'draft' check (status in ('draft','approved','paid')),
  reference text, created_at timestamptz not null default now(), paid_at timestamptz,
  unique (gym_id, period_start, period_end, currency)
);
create table gym_earnings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms,
  checkin_id uuid unique references checkins,
  kind text not null check (kind in ('per_visit','monthly','revenue_share')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  payout_id uuid references gym_payouts,
  earned_on date not null,
  created_at timestamptz not null default now()
);
create index on gym_earnings (gym_id, earned_on);

create table trainers (
  user_id uuid primary key references users on delete cascade,
  bio text not null default '', years_experience smallint not null default 0 check (years_experience between 0 and 70),
  specializations text[] not null default '{}', trains text not null default 'mixed' check (trains in ('mixed','women','men')),
  session_price_minor bigint not null check (session_price_minor >= 0), currency char(3) not null, session_minutes smallint not null default 60,
  cancel_hours smallint not null default 12, status text not null default 'pending' check (status in ('pending','verified','suspended')),
  rating_avg numeric(3,2) not null default 0, rating_count integer not null default 0
);
create table trainer_certifications (
  id uuid primary key default gen_random_uuid(), trainer_id uuid not null references trainers on delete cascade,
  name text not null, issuer text not null, issued_on date, document_url text, verified boolean not null default false
);
create table trainer_gyms (trainer_id uuid not null references trainers on delete cascade, gym_id uuid not null references gyms on delete cascade, primary key (trainer_id, gym_id));
create table trainer_availability (
  id uuid primary key default gen_random_uuid(), trainer_id uuid not null references trainers on delete cascade,
  weekday smallint not null check (weekday between 1 and 7), from_min smallint not null check (from_min between 0 and 1439), to_min smallint not null check (to_min between 1 and 1440), check (to_min > from_min)
);
create index on trainer_availability (trainer_id);
create table bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  trainer_id uuid references trainers,
  gym_id uuid references gyms,
  starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled','completed','no_show')),
  price_minor bigint not null default 0, currency char(3),
  cancelled_by uuid references users, created_at timestamptz not null default now(),
  check (ends_at > starts_at), check (trainer_id is not null or gym_id is not null)
);
create unique index bookings_trainer_slot on bookings (trainer_id, starts_at) where status in ('pending','confirmed');
create index on bookings (user_id, starts_at);
create index on bookings (gym_id, starts_at);
create table trainer_reviews (
  booking_id uuid primary key references bookings, trainer_id uuid not null references trainers, user_id uuid not null references users,
  stars smallint not null check (stars between 1 and 5), body text not null default '', created_at timestamptz not null default now()
);
create index on trainer_reviews (trainer_id);
create unique index gym_earnings_one_monthly on gym_earnings (gym_id, earned_on) where kind = 'monthly';
create index on gym_earnings (payout_id);
