-- South Laine Middle School · Laine Learn (the learning management system)
-- Run this in Supabase → SQL Editor → New query → Run, after assignments.sql.
-- It is safe to run more than once.

-- Course content: folders, documents, links and assignments, in order.
-- Content stays with the course from term to term; assignments belong to one term.
create table if not exists lms_items (
  id bigint generated always as identity primary key,
  course text not null,
  parent_id bigint references lms_items (id) on delete cascade,  -- the folder it's in (empty = top level)
  kind text not null check (kind in ('folder', 'document', 'link', 'assignment')),
  title text not null,
  body text,                                                     -- document text or a short description
  url text,                                                      -- for links
  assignment_id bigint references assignments (id) on delete cascade,
  visible boolean not null default true,                         -- hidden items are only seen by teachers
  position int not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists lms_announcements (
  id bigint generated always as identity primary key,
  course text not null,
  term text not null,
  title text not null,
  body text not null,
  created_by text,
  created_at timestamptz not null default now()
);

-- One submission per student per assignment (resubmitting replaces it).
create table if not exists lms_submissions (
  id text primary key,                                           -- assignment_id|student_id
  assignment_id bigint not null references assignments (id) on delete cascade,
  student_id bigint not null,
  body text,
  url text,
  status text not null default 'Submitted' check (status in ('Submitted', 'Graded', 'Returned')),
  late boolean not null default false,
  attempt int not null default 1,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists lms_threads (
  id bigint generated always as identity primary key,
  course text not null,
  term text not null,
  title text not null,
  body text,
  author_id text,
  author_name text,
  locked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists lms_posts (
  id bigint generated always as identity primary key,
  thread_id bigint not null references lms_threads (id) on delete cascade,
  body text not null,
  author_id text,
  author_name text,
  created_at timestamptz not null default now()
);

create index if not exists lms_items_course on lms_items (course);
create index if not exists lms_ann_course on lms_announcements (course, term);
create index if not exists lms_sub_asg on lms_submissions (assignment_id);
create index if not exists lms_sub_student on lms_submissions (student_id);
create index if not exists lms_threads_course on lms_threads (course, term);
create index if not exists lms_posts_thread on lms_posts (thread_id);

alter table lms_items enable row level security;
alter table lms_announcements enable row level security;
alter table lms_submissions enable row level security;
alter table lms_threads enable row level security;
alter table lms_posts enable row level security;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
