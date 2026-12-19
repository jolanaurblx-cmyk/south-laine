-- South Laine Middle School · Scheduled meetings (student–faculty and faculty–faculty)
-- Run this in Supabase → SQL Editor → New query → Run. It is safe to run more than once.

create table if not exists appointments (
  id bigint generated always as identity primary key,
  title text not null,
  starts_at timestamptz not null,
  minutes int not null default 15 check (minutes between 5 and 240),
  place text not null,
  notes text,
  organizer_id text not null,          -- portal user (Discord ID)
  organizer_name text,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists appointment_people (
  id text primary key,                 -- appointment_id|person key
  appointment_id bigint not null references appointments (id) on delete cascade,
  person text not null,                -- 'u:<Discord ID>' for portal users, 's:<student id>' for students without an account
  name text,
  role text,
  rsvp text not null default 'Pending' check (rsvp in ('Pending', 'Accepted', 'Declined')),
  notice text,
  created_at timestamptz not null default now()
);
create index if not exists appointment_people_person on appointment_people (person);
create index if not exists appointments_start on appointments (starts_at);

alter table appointments enable row level security;
alter table appointment_people enable row level security;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
