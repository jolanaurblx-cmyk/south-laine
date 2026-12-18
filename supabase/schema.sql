-- South Laine Middle School · Phase 1 database
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Row Level Security is turned on with no policies, so the public "anon" key can't read
-- anything. Only the website's server functions (using the service role key) can.

create table if not exists users (
  id text primary key,                 -- Discord user id
  username text not null,              -- Discord username
  global_name text,                    -- server nickname or Discord display name
  display_name text,                   -- name shown in the staff directory, e.g. "Mr. Hale"
  avatar text,
  rank text not null default 'visitor',
  roblox_id text,
  bio text,
  last_login timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  id text primary key,                 -- enroll_caps, open_positions, role_map, term
  value jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists announcements (
  id bigint generated always as identity primary key,
  title text not null,
  body text not null,
  author text,
  created_at timestamptz not null default now()
);

create table if not exists events (
  id bigint generated always as identity primary key,
  start_date date not null,
  end_date date,
  title text not null,
  category text not null,
  time text,
  place text,
  description text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists students (
  id bigint generated always as identity primary key,
  roblox_user text not null unique,
  roblox_id text,
  discord_id text,
  discord_user text,
  character text,
  grade int not null check (grade in (6, 7)),
  enrolled_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists enroll_apps (
  id bigint generated always as identity primary key,
  discord_id text not null,
  discord_user text,
  roblox_user text not null,
  roblox_id text,
  character text not null,
  grade int not null check (grade in (6, 7)),
  elective text,
  clubs jsonb not null default '[]',
  sessions jsonb not null default '[]',
  background text,
  heard text,
  status text not null default 'Pending',   -- Pending, Lottery pool, Waitlisted, Accepted, Declined
  waitlist int,
  via_lottery boolean not null default false,
  decided_by text,
  created_at timestamptz not null default now()
);

create table if not exists lotteries (
  id bigint generated always as identity primary key,
  grade int not null,
  seats int not null,
  drawn jsonb not null,                      -- names in the order they were drawn
  run_by text,
  created_at timestamptz not null default now()
);

create table if not exists alerts (
  id bigint generated always as identity primary key,
  kind text not null,
  grade int,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists job_apps (
  id bigint generated always as identity primary key,
  discord_id text not null,                  -- verified by Discord sign-in
  discord_user text,
  discord_given_id text,                     -- the ID they typed on the form
  rp_name text not null,
  roblox_user text not null,
  roblox_id text,
  gender text,
  age15 text,
  timezone text,
  start_date text,
  position text not null,
  experience text,
  apart text,
  availability int,
  dedication int,
  strengths text,
  hr_questions text,
  status text not null default 'Pending',    -- Pending, Accepted, Denied
  feedback text,
  decided_by text,
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  actor text,
  action text not null,
  created_at timestamptz not null default now()
);

create index if not exists enroll_apps_grade_status on enroll_apps (grade, status);
create index if not exists events_start on events (start_date);

alter table users enable row level security;
alter table settings enable row level security;
alter table announcements enable row level security;
alter table events enable row level security;
alter table students enable row level security;
alter table enroll_apps enable row level security;
alter table lotteries enable row level security;
alter table alerts enable row level security;
alter table job_apps enable row level security;
alter table audit_log enable row level security;

-- Starting settings (change them later in the portal)
insert into settings (id, value) values
  ('enroll_caps', '{"6": 30, "7": 30}'),
  ('open_positions', '{"instructor": true, "advisor": true}'),
  ('term', '"Term 1 · Winter 2026–27"')
on conflict (id) do nothing;

insert into events (start_date, title, category, description) values
  ('2026-12-07', 'Founders Day', 'School Events', 'South Laine Middle School was founded on December 7, 2026.')
on conflict do nothing;

-- Permissions: lets the website's server (service_role) use the tables.
-- Newer Supabase projects don't always grant this automatically.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
