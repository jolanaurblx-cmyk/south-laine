-- South Laine Middle School · Banking (Robux payment notices)
-- Run this in Supabase → SQL Editor → New query → Run. It is safe to run more than once.

create table if not exists payments (
  id bigint generated always as identity primary key,
  recipient_id text not null,            -- portal user (Discord ID)
  recipient_name text,
  recipient_rank text,
  amount int not null check (amount between 1 and 10000000),   -- Robux
  category text not null,                -- Paycheck, Bonus, Event Prize, Reimbursement, Other
  memo text,
  kind text not null check (kind in ('Group payout', 'Roleplay')),
  status text not null default 'Recorded' check (status in ('Recorded', 'Voided')),
  notice text,                           -- Discord delivery status
  created_by text,
  voided_by text,
  created_at timestamptz not null default now()
);
create index if not exists payments_recipient on payments (recipient_id);

alter table payments enable row level security;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
