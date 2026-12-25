-- People, places and gyms.
create extension if not exists postgis;
create extension if not exists pg_trgm;

create table countries (
  code char(2) primary key,
  name text not null,
  currency char(3) not null,
  phone_prefix text not null,
  default_locale text not null default 'en',
  units text not null default 'metric' check (units in ('metric','imperial')),
  active boolean not null default true
);
create table cities (
  id text primary key,
  country_code char(2) not null references countries,
  name text not null,
  timezone text not null,
  center geography(Point,4326) not null,
  radius_m integer not null check (radius_m between 1000 and 100000)
);
create index on cities (country_code);

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  phone text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  password_hash text not null,
  full_name text not null check (length(full_name) between 1 and 80),
  birth_date date,
  gender text check (gender in ('female','male','undisclosed')),
  photo_url text,
  city_id text references cities,
  locale text not null default 'en',
  units text not null default 'metric' check (units in ('metric','imperial')),
  status text not null default 'active' check (status in ('active','suspended','deleted')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create unique index users_email_key on users (email);
create unique index users_phone_key on users (phone) where phone is not null;
create index on users (city_id);
create index on users (last_seen_at);

create table user_roles (
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('admin','trainer')),
  granted_by uuid references users,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);
create table refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  family uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index on refresh_tokens (family);
create index on refresh_tokens (user_id);

create table user_preferences (
  user_id uuid primary key references users on delete cascade,
  goal text check (goal in ('weight_loss','muscle_building','strength','general_fitness','bodybuilding','athletic','health')),
  level text check (level in ('beginner','intermediate','advanced')),
  height_cm numeric(4,1) check (height_cm between 90 and 250),
  budget_minor bigint check (budget_minor >= 0),
  max_distance_m integer not null default 5000 check (max_distance_m between 500 and 50000),
  preferred_hour smallint not null default 18 check (preferred_hour between 0 and 23),
  days_per_week smallint not null default 3 check (days_per_week between 1 and 7),
  vibe text not null default 'any' check (vibe in ('quiet','energetic','any')),
  tier text not null default 'any' check (tier in ('budget','premium','any')),
  access text not null default 'mixed' check (access in ('mixed','women','men')),
  equipment text[] not null default '{}',
  facilities text[] not null default '{}',
  wants_trainer boolean not null default false,
  wants_multi_gym boolean not null default false,
  home geography(Point,4326),
  updated_at timestamptz not null default now()
);
create table privacy_settings (
  user_id uuid primary key references users on delete cascade,
  profile_public boolean not null default false,
  share_workouts boolean not null default false,
  name_on_zones boolean not null default false
);

create table equipment_types (code text primary key, name text not null);
create table facility_types (code text primary key, name text not null);

create table gyms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(name) between 2 and 100),
  description text not null default '',
  city_id text not null references cities,
  address text not null,
  location geography(Point,4326) not null,
  phone text,
  website text,
  socials jsonb not null default '{}',
  capacity integer check (capacity between 1 and 5000),
  tier text not null default 'budget' check (tier in ('budget','premium')),
  has_trainers boolean not null default false,
  status text not null default 'pending' check (status in ('pending','verified','rejected','suspended')),
  source text not null check (source in ('owner','user_suggestion','admin','third_party')),
  source_ref text,
  is_sample boolean not null default false,
  rating_avg numeric(3,2) not null default 0,
  rating_count integer not null default 0,
  created_by uuid references users,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gyms_location_idx on gyms using gist (location);
create index gyms_name_idx on gyms using gin (name gin_trgm_ops);
create index on gyms (city_id, status);

create table gym_photos (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  url text not null, position smallint not null default 0, verified boolean not null default false,
  created_at timestamptz not null default now()
);
create index on gym_photos (gym_id);
create table gym_equipment (
  gym_id uuid not null references gyms on delete cascade,
  code text not null references equipment_types,
  quantity integer check (quantity > 0),
  primary key (gym_id, code)
);
create table gym_facilities (
  gym_id uuid not null references gyms on delete cascade,
  code text not null references facility_types,
  primary key (gym_id, code)
);
-- Minutes after midnight in the gym's own city. A session that crosses midnight is stored as two rows.
create table gym_hours (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  weekday smallint not null check (weekday between 1 and 7), -- ISO, 1 = Monday
  opens_min smallint not null check (opens_min between 0 and 1439),
  closes_min smallint not null check (closes_min between 1 and 1440),
  access text not null default 'mixed' check (access in ('mixed','women','men')),
  check (closes_min > opens_min)
);
create index on gym_hours (gym_id, weekday);
create table gym_prices (
  gym_id uuid not null references gyms on delete cascade,
  kind text not null check (kind in ('day','week','month')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  updated_at timestamptz not null default now(),
  primary key (gym_id, kind)
);
-- Owners and employees are both staff. The role decides what they may do.
create table gym_staff (
  gym_id uuid not null references gyms on delete cascade,
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('owner','manager','reception')),
  added_by uuid references users,
  added_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);
create index on gym_staff (user_id);
create table gym_claims (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  user_id uuid not null references users on delete cascade,
  evidence text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references users, decided_at timestamptz, note text,
  created_at timestamptz not null default now()
);
create unique index gym_claims_open on gym_claims (gym_id, user_id) where status = 'pending';
create table gym_change_requests (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  user_id uuid not null references users on delete cascade,
  changes jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references users, decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on gym_change_requests (gym_id);
create table gym_reviews (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  user_id uuid not null references users on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  body text not null default '' check (length(body) <= 1000),
  verified_visit boolean not null default false,
  status text not null default 'visible' check (status in ('visible','hidden')),
  created_at timestamptz not null default now(),
  unique (gym_id, user_id)
);
create table gym_favorites (
  user_id uuid not null references users on delete cascade,
  gym_id uuid not null references gyms on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, gym_id)
);
create table occupancy_reports (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade,
  people integer not null check (people >= 0),
  source text not null check (source in ('staff','access_control')),
  reported_by uuid references users,
  at timestamptz not null default now()
);
create index on occupancy_reports (gym_id, at desc);

create table app_config (
  key text primary key,
  value jsonb not null,
  updated_by uuid references users,
  updated_at timestamptz not null default now()
);
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references users,
  action text not null,
  subject_type text not null,
  subject_id text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on audit_logs (at desc);
create index on audit_logs (subject_type, subject_id);
-- Audit history cannot be edited or removed, even by the application.
create function audit_is_append_only() returns trigger language plpgsql as $$ begin raise exception 'audit_logs is append only'; end $$;
create trigger audit_logs_locked before update or delete on audit_logs for each row execute function audit_is_append_only();
