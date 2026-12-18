-- South Laine Middle School · Assignments
-- Run this in Supabase → SQL Editor → New query → Run, after phase2.sql.
-- It is safe to run more than once.

create table if not exists assignments (
  id bigint generated always as identity primary key,
  course text not null,
  term text not null,
  title text not null,
  category text not null default 'Classwork',   -- Classwork, Homework, Quiz, Test, Project
  description text,
  due_date date,
  points int not null default 100 check (points between 1 and 1000),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists assignment_scores (
  id text primary key,                            -- assignment_id|student_id
  assignment_id bigint not null references assignments (id) on delete cascade,
  student_id bigint not null,
  score numeric check (score >= 0),               -- empty = not graded yet
  status text not null default 'Graded' check (status in ('Graded', 'Late', 'Missing', 'Excused')),
  feedback text,
  graded_by text,
  created_at timestamptz not null default now()
);

create index if not exists assignments_course on assignments (course, term);
create index if not exists assignment_scores_student on assignment_scores (student_id);

alter table assignments enable row level security;
alter table assignment_scores enable row level security;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
