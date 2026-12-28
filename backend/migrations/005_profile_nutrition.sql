-- Onboarding answers, consent, and the rest of the nutrition data.
-- Body numbers and food restrictions are optional. They are stored only while a consent row is open.
create table consents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('body','food')), notice_version text not null,
  granted_at timestamptz not null, withdrawn_at timestamptz
);
create unique index consents_open on consents (user_id, kind) where withdrawn_at is null;

create table onboarding_progress (
  user_id uuid primary key references users on delete cascade,
  step smallint not null default 1 check (step between 1 and 7), draft jsonb not null default '{}',
  completed_at timestamptz, updated_at timestamptz not null
);
create table fitness_profiles (
  user_id uuid primary key references users on delete cascade,
  goals text[] not null default '{}', experience text check (experience in ('complete_beginner','beginner','intermediate','advanced')),
  situation text check (situation in ('gym','home','starting')), session_minutes smallint check (session_minutes between 10 and 240),
  train_where text check (train_where in ('gym','home','both')), styles text[] not null default '{}',
  diet text check (diet in ('everything','vegetarian','vegan','pescatarian','eggs_no_meat')), meals_per_day smallint check (meals_per_day between 1 and 8),
  habits text[] not null default '{}', nutrition_goal text check (nutrition_goal in ('protein','eat_less','eat_enough','fibre','less_sugar','balanced')),
  updated_at timestamptz not null
);
-- Kept apart from the rest so that withdrawing consent deletes one row.
create table food_restrictions (
  user_id uuid primary key references users on delete cascade,
  allergens text[] not null default '{}', rules text[] not null default '{}', updated_at timestamptz not null
);

alter table foods
  add sugar_g numeric(6,2), add sat_fat_g numeric(7,3), add sodium_mg numeric(8,2), add calcium_mg numeric(8,2), add iron_mg numeric(7,2), add magnesium_mg numeric(8,2), add potassium_mg numeric(8,2),
  add vitamin_c_mg numeric(8,2), add vitamin_a_ug numeric(8,2), add folate_ug numeric(8,2), add b12_ug numeric(7,2),
  add food_group text, add kind text check (kind in ('p','d','e','s','m')), add allergens text[] not null default '{}', add search_words text not null default '';
comment on column foods.kind is 'p plant, d dairy, e egg, s seafood, m meat';
-- A food somebody typed in belongs to them, so it goes when their account does.
alter table foods drop constraint foods_created_by_fkey, add constraint foods_created_by_fkey foreign key (created_by) references users on delete cascade;
alter table food_logs drop constraint food_logs_food_id_fkey, add constraint food_logs_food_id_fkey foreign key (food_id) references foods on delete cascade;
create index foods_owner_idx on foods (created_by) where created_by is not null;
alter table food_logs add client_id uuid;
create unique index food_logs_client on food_logs (user_id, client_id) where client_id is not null;
create index on food_logs (food_id);
