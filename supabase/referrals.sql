-- South Laine Middle School · More referral types (teacher and administrative referrals)
-- Run this in Supabase → SQL Editor → New query → Run. It is safe to run more than once.

alter table referrals drop constraint if exists referrals_action_check;
alter table referrals add constraint referrals_action_check check (action in (
  'Warning', 'Student Conference', 'Guardian Contact', 'Seat Change', 'Loss of Privilege', 'Detention', 'Office Referral',
  'Administrative Warning', 'Restorative Conference', 'Behavior Contract', 'Removal from Activities', 'In-School Suspension', 'Suspension'
));

-- Office Referrals stay Open until an administrator decides the outcome.
alter table referrals add column if not exists status text;           -- Open or Resolved (Office Referrals only)
alter table referrals add column if not exists outcome text;          -- what administration decided
alter table referrals add column if not exists resolution text;       -- administrator's note
alter table referrals add column if not exists resolved_by text;
alter table referrals add column if not exists resolved_at timestamptz;
