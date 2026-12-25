-- Training, points, territory and competition.
create table exercises (
  id text primary key,
  name text not null, category text not null, muscles text not null,
  load_kind text not null check (load_kind in ('bar','db','stack','body','time','dist')),
  level text not null check (level in ('beginner','intermediate','advanced')),
  instructions text[] not null, media_url text
);
create index on exercises (category);
create table routines (
  id uuid primary key default gen_random_uuid(),
  code text unique, -- set for built-in routines
  owner_id uuid references users on delete cascade, -- null means built in
  name text not null check (length(name) between 1 and 60),
  level text check (level in ('beginner','intermediate','advanced')),
  est_minutes smallint check (est_minutes between 1 and 300),
  created_at timestamptz not null default now()
);
create index on routines (owner_id);
create table routine_exercises (
  routine_id uuid not null references routines on delete cascade,
  position smallint not null,
  exercise_id text not null references exercises,
  sets smallint not null check (sets between 1 and 20),
  reps smallint not null check (reps between 1 and 1000), -- seconds when the exercise is timed or covers distance
  weight_kg numeric(6,2) check (weight_kg >= 0),
  rest_s smallint not null default 90,
  primary key (routine_id, position)
);
create table scheduled_workouts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  routine_id uuid not null references routines on delete cascade, on_date date not null, unique (user_id, routine_id, on_date)
);
create table workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  client_id uuid not null, -- made by the app, so a retry never creates a second workout
  routine_id uuid references routines on delete set null,
  title text not null check (length(title) between 1 and 60),
  status text not null default 'open' check (status in ('open','finished','discarded')),
  started_at timestamptz not null, finished_at timestamptz,
  local_date date, notes text not null default '',
  total_sets integer not null default 0, volume_kg numeric(10,2) not null default 0,
  verification text not null default 'unverified' check (verification in ('unverified','gym_checkin','device','flagged')),
  unique (user_id, client_id), check (finished_at is null or finished_at >= started_at)
);
create index on workouts (user_id, started_at desc);
create table workout_sets (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references workouts on delete cascade,
  client_id uuid not null,
  exercise_id text not null references exercises,
  weight_kg numeric(6,2) check (weight_kg between 0 and 600),
  reps smallint check (reps between 1 and 1000),
  distance_m integer check (distance_m between 1 and 300000),
  duration_s integer check (duration_s between 1 and 86400),
  rest_s integer check (rest_s between 0 and 7200),
  logged_at timestamptz not null default now(),
  unique (workout_id, client_id),
  check (reps is not null or duration_s is not null)
);
create index on workout_sets (exercise_id);
create table personal_records (
  user_id uuid not null references users on delete cascade,
  exercise_id text not null references exercises,
  kind text not null check (kind in ('e1rm','reps','distance','duration')),
  value numeric(10,2) not null,
  workout_id uuid not null references workouts on delete cascade,
  achieved_at timestamptz not null,
  primary key (user_id, exercise_id, kind)
);
create table body_measurements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('weight_kg','waist_cm','chest_cm','hips_cm','arm_cm','thigh_cm','body_fat_pct')),
  value numeric(6,2) not null check (value > 0), measured_at timestamptz not null default now()
);
create index on body_measurements (user_id, kind, measured_at desc);
create table progress_photos (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, storage_key text not null, taken_on date not null, created_at timestamptz not null default now()
);
create index on progress_photos (user_id, taken_on);

-- Every award is one row. The unique key means a retry cannot pay twice.
create table points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  kind text not null,
  source_id text not null,
  points integer not null,
  charge integer not null default 0,
  local_date date not null,
  at timestamptz not null default now(),
  unique (user_id, kind, source_id)
);
create index on points_ledger (user_id, local_date);
create index on points_ledger (at);
create table point_balances (
  user_id uuid primary key references users on delete cascade,
  points integer not null default 0 check (points >= 0),
  charge integer not null default 0 check (charge >= 0),
  xp integer not null default 0 check (xp >= 0)
);
create table streaks (
  user_id uuid primary key references users on delete cascade,
  current integer not null default 0, longest integer not null default 0, last_date date
);
create table activity_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  reason text not null, subject_type text not null, subject_id text not null, detail jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','cleared','confirmed')),
  created_at timestamptz not null default now(), reviewed_by uuid references users, reviewed_at timestamptz
);
create index on activity_flags (status, created_at);

create table crews (
  id uuid primary key default gen_random_uuid(), name text not null unique check (length(name) between 3 and 40),
  city_id text not null references cities, created_by uuid references users, created_at timestamptz not null default now()
);
create table crew_members (
  user_id uuid primary key references users on delete cascade, -- one crew each
  crew_id uuid not null references crews on delete cascade, role text not null default 'member' check (role in ('captain','member')), joined_at timestamptz not null default now()
);
create index on crew_members (crew_id);

-- A zone gets a row the first time somebody acts on it. Its id is city:q:r.
create table zones (
  id text primary key, city_id text not null references cities, q integer not null, r integer not null,
  center geography(Point,4326) not null, unique (city_id, q, r)
);
create index zones_center_idx on zones using gist (center);
create table zone_ownership (
  zone_id text primary key references zones on delete cascade,
  side_id uuid not null, -- a crew id, or a user id for somebody with no crew
  side_kind text not null check (side_kind in ('crew','user')),
  captured_by uuid not null references users on delete cascade,
  strength smallint not null check (strength between 1 and 5),
  captured_at timestamptz not null default now(),
  protected_until timestamptz not null
);
create index on zone_ownership (side_id);
create table zone_events (
  id uuid primary key default gen_random_uuid(), zone_id text not null references zones on delete cascade,
  user_id uuid not null references users on delete cascade, side_id uuid not null,
  action text not null check (action in ('claim','attack','capture','reinforce')),
  charge integer not null, strength_after smallint not null, local_date date not null, at timestamptz not null default now()
);
create index on zone_events (user_id, local_date);
create index on zone_events (zone_id, at desc);

create table leaderboard_snapshots (
  scope text not null, scope_id text not null, period text not null, period_start date not null,
  user_id uuid not null references users on delete cascade, rank integer not null, points integer not null,
  primary key (scope, scope_id, period, period_start, user_id)
);
create table challenges (
  id uuid primary key default gen_random_uuid(), name text not null,
  kind text not null check (kind in ('seven_day','consistency','strength','cardio','habit','attendance','team')),
  unit text not null, target numeric(10,2) not null check (target > 0), starts_on date not null, ends_on date not null, reward_points integer not null default 0,
  country_code char(2) references countries, created_by uuid references users, check (ends_on >= starts_on)
);
create table challenge_participants (
  challenge_id uuid not null references challenges on delete cascade, user_id uuid not null references users on delete cascade,
  progress numeric(10,2) not null default 0, joined_at timestamptz not null default now(), completed_at timestamptz, primary key (challenge_id, user_id)
);
create index on challenge_participants (user_id);
create table badges (id text primary key, name text not null, description text not null);
create table user_badges (user_id uuid not null references users on delete cascade, badge_id text not null references badges, earned_at timestamptz not null default now(), primary key (user_id, badge_id));
