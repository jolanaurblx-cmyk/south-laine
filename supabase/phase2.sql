-- South Laine Middle School · Phase 2 tables (schedules, grades, attendance, records)
-- If you already ran schema.sql for Phase 1, paste ONLY this file into
-- Supabase → SQL Editor → New query → Run. It is safe to run more than once.

alter table students add column if not exists schedule jsonb;

create table if not exists grades (
  id text primary key,                 -- student_id|term|period
  student_id bigint not null,
  term text not null,
  period int not null,
  course text not null,
  grade int not null check (grade between 0 and 100),
  updated_by text,
  created_at timestamptz not null default now()
);

create table if not exists attendance (
  id text primary key,                 -- student_id|date|period
  student_id bigint not null,
  date date not null,
  period int not null,
  course text,
  status text not null check (status in ('P', 'T', 'A')),
  term text,
  marked_by text,
  created_at timestamptz not null default now()
);

create table if not exists referrals (
  id bigint generated always as identity primary key,
  student_id bigint not null,
  action text not null check (action in ('Warning', 'Detention', 'Suspension')),
  reason text not null,
  source text not null default 'Portal',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists reviews (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('note', 'schedule')),
  student_id bigint not null,
  text text,
  period int,
  from_course text,
  to_course text,
  reason text,
  created_by text,
  status text not null default 'Pending',  -- Pending, Approved, Denied
  reviewer text,
  comment text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists meetings (
  id bigint generated always as identity primary key,
  student_id bigint not null,
  topic text not null,
  detail text,
  preferred_time text,
  place text,
  advisor_pref text,
  source text not null default 'Website',
  status text not null default 'Requested',  -- Requested, Scheduled, Completed, Declined, Cancelled
  meet_at text,
  meet_place text,
  handled_by text,
  reply text,
  created_at timestamptz not null default now()
);

create table if not exists health_visits (
  id bigint generated always as identity primary key,
  student_id bigint not null,
  concern text not null,
  action text not null,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists history (
  id bigint generated always as identity primary key,
  student_id bigint not null,
  term text not null,
  courses jsonb not null,                -- [{c, g, h}]
  att jsonb,                             -- {P, T, A}
  transfer boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists reports_sent (
  id bigint generated always as identity primary key,
  title text not null,
  recipient text not null,
  status text not null,
  sent_by text,
  created_at timestamptz not null default now()
);

create index if not exists grades_student on grades (student_id, term);
create index if not exists attendance_date on attendance (date);
create index if not exists attendance_student on attendance (student_id);

alter table grades enable row level security;
alter table attendance enable row level security;
alter table referrals enable row level security;
alter table reviews enable row level security;
alter table meetings enable row level security;
alter table health_visits enable row level security;
alter table history enable row level security;
alter table reports_sent enable row level security;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Roblox account linking and group verification
alter table users add column if not exists roblox_user_id text;      -- verified through Roblox sign-in
alter table users add column if not exists roblox_username text;
alter table users add column if not exists discord_rank text;        -- position from Discord roles
alter table users add column if not exists group_rank int;           -- rank number in the Roblox group
alter table users add column if not exists roblox_rank text;         -- position from the Roblox group
