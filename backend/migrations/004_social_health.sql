-- Community, nutrition, rewards, devices, Coach and support.
-- One row per pair. user_a is always the smaller id, so A-B and B-A cannot both exist.
create table friendships (
  user_a uuid not null references users on delete cascade, user_b uuid not null references users on delete cascade,
  requested_by uuid not null references users on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(), accepted_at timestamptz,
  primary key (user_a, user_b), check (user_a < user_b), check (requested_by in (user_a, user_b))
);
create index on friendships (user_b);
create table follows (follower_id uuid not null references users on delete cascade, followed_id uuid not null references users on delete cascade, created_at timestamptz not null default now(), primary key (follower_id, followed_id), check (follower_id <> followed_id));
create index on follows (followed_id);
create table blocks (blocker_id uuid not null references users on delete cascade, blocked_id uuid not null references users on delete cascade, created_at timestamptz not null default now(), primary key (blocker_id, blocked_id), check (blocker_id <> blocked_id));
create index on blocks (blocked_id);
create table groups (id uuid primary key default gen_random_uuid(), name text not null, description text not null default '', visibility text not null default 'public' check (visibility in ('public','private')), created_by uuid references users, created_at timestamptz not null default now());
create table group_members (group_id uuid not null references groups on delete cascade, user_id uuid not null references users on delete cascade, role text not null default 'member' check (role in ('admin','member')), joined_at timestamptz not null default now(), primary key (group_id, user_id));
create index on group_members (user_id);
create table posts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, group_id uuid references groups on delete cascade,
  body text not null default '' check (length(body) <= 2000), workout_id uuid references workouts on delete set null, badge_id text references badges,
  audience text not null default 'friends' check (audience in ('public','friends','group')), status text not null default 'visible' check (status in ('visible','hidden')), created_at timestamptz not null default now()
);
create index on posts (user_id, created_at desc);
create index on posts (group_id, created_at desc);
create table post_reactions (post_id uuid not null references posts on delete cascade, user_id uuid not null references users on delete cascade, created_at timestamptz not null default now(), primary key (post_id, user_id));
create table post_comments (id uuid primary key default gen_random_uuid(), post_id uuid not null references posts on delete cascade, user_id uuid not null references users on delete cascade, body text not null check (length(body) between 1 and 1000), status text not null default 'visible' check (status in ('visible','hidden')), created_at timestamptz not null default now());
create index on post_comments (post_id, created_at);
create table reports (
  id uuid primary key default gen_random_uuid(), reporter_id uuid not null references users on delete cascade, subject_type text not null check (subject_type in ('user','post','comment','review','gym')), subject_id text not null,
  reason text not null, status text not null default 'open' check (status in ('open','actioned','dismissed')), handled_by uuid references users, handled_at timestamptz, created_at timestamptz not null default now()
);
create index on reports (status, created_at);
create table complaints (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, gym_id uuid references gyms, subject text not null, body text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved')), handled_by uuid references users, created_at timestamptz not null default now(), resolved_at timestamptz
);
create index on complaints (status, created_at);
create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, kind text not null, data jsonb not null default '{}', read_at timestamptz, created_at timestamptz not null default now());
create index on notifications (user_id, created_at desc);
create table push_tokens (token text primary key, user_id uuid not null references users on delete cascade, platform text not null check (platform in ('ios','android','web')), created_at timestamptz not null default now());
create index on push_tokens (user_id);

-- A nutrient that the source does not give stays null. It is never guessed.
create table foods (
  id uuid primary key default gen_random_uuid(), name text not null, source text not null, source_ref text,
  kcal numeric(6,1) not null check (kcal >= 0), protein_g numeric(6,2), carbs_g numeric(6,2), fat_g numeric(6,2), fibre_g numeric(6,2), -- per 100 g
  serving_name text not null, serving_g numeric(7,2) not null check (serving_g > 0),
  verified boolean not null default false, created_by uuid references users, unique (source, source_ref)
);
create index foods_name_idx on foods using gin (name gin_trgm_ops);
create table food_logs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, food_id uuid not null references foods, meal text not null check (meal in ('breakfast','lunch','dinner','snack')),
  grams numeric(7,1) not null check (grams > 0), local_date date not null, logged_at timestamptz not null default now()
);
create index on food_logs (user_id, local_date);
create table water_logs (user_id uuid not null references users on delete cascade, local_date date not null, ml integer not null default 0 check (ml between 0 and 20000), primary key (user_id, local_date));
create table nutrition_targets (user_id uuid primary key references users on delete cascade, kcal integer not null check (kcal between 1000 and 8000), protein_g integer not null, carbs_g integer not null, fat_g integer not null, is_custom boolean not null default false, updated_at timestamptz not null default now());

create table partners (id uuid primary key default gen_random_uuid(), name text not null, kind text not null check (kind in ('gym','supplement','equipment','trainer','other')), country_code char(2) not null references countries, contact_email text, status text not null default 'pending' check (status in ('pending','active','ended')), created_at timestamptz not null default now());
create table promotions (id uuid primary key default gen_random_uuid(), name text not null, partner_id uuid references partners, body text not null default '', starts_at timestamptz not null, ends_at timestamptz not null, country_code char(2) references countries, active boolean not null default false, check (ends_at > starts_at));
create table rewards (id uuid primary key default gen_random_uuid(), partner_id uuid references partners, name text not null, terms text not null default '', cost_points integer not null check (cost_points > 0), stock integer check (stock >= 0), valid_days smallint not null default 30, active boolean not null default false);
create table redemptions (id uuid primary key default gen_random_uuid(), reward_id uuid not null references rewards, user_id uuid not null references users on delete cascade, code text not null unique, cost_points integer not null, redeemed_at timestamptz not null default now(), expires_at timestamptz not null, used_at timestamptz);
create index on redemptions (user_id);

create table device_connections (id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, provider text not null, scopes text[] not null default '{}', token_encrypted text, connected_at timestamptz not null default now(), revoked_at timestamptz);
create unique index device_connections_live on device_connections (user_id, provider) where revoked_at is null;
create table activity_records (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, provider text not null, external_id text not null,
  kind text not null check (kind in ('steps','distance','active_kcal','heart_rate','workout')), value numeric(12,2) not null, unit text not null, starts_at timestamptz not null, ends_at timestamptz not null, unique (user_id, provider, external_id)
);
create index on activity_records (user_id, kind, starts_at desc);
create table coach_conversations (id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade, created_at timestamptz not null default now());
create index on coach_conversations (user_id);
create table coach_messages (id uuid primary key default gen_random_uuid(), conversation_id uuid not null references coach_conversations on delete cascade, role text not null check (role in ('user','coach')), body text not null, safety text, created_at timestamptz not null default now());
create index on coach_messages (conversation_id, created_at);
