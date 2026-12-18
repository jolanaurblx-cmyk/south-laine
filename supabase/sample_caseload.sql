-- South Laine MS: fictional sample caseload
-- Adds 12 made-up students (6th and 7th grade) with schedules, grades,
-- attendance, referrals, records waiting for review, advising meetings,
-- nurse visits and one transfer transcript, so the SIS Portal has data to show.
--
-- Run it in Supabase: SQL Editor -> New query -> paste -> Run.
-- Run supabase/phase2.sql first. Safe to run twice (it skips students that exist).
-- Every sample student's Roblox username starts with "sample_".
-- To remove all of it later, run the REMOVE block at the bottom.

do $$
declare
  t text := coalesce((select value #>> '{}' from settings where id = 'term'), 'Term 1 · Winter 2026–27');
  s6 text[] := array['Foundations for Pre-Algebra','English Language Arts (6th)','Science (6th)','Social Studies','Foundations for MS French','Visual Art'];
  s7 text[] := array['Pre-Algebra','English Language Arts (7th)','Earth and Space Science','World History','Visual Art','Psychology'];
  -- username, character name, grade, elective, average grade, absence %, tardy %
  roster jsonb := '[
    ["sample_avareyes",    "Ava Reyes",     6, null, 94,  2,  3],
    ["sample_masonbrooks", "Mason Brooks",  6, null, 68, 18,  8],
    ["sample_lilychen",    "Lily Chen",     6, null, 92,  0,  2],
    ["sample_elijahcarter","Elijah Carter", 6, null, 81,  4, 15],
    ["sample_harpernguyen","Harper Nguyen", 6, null, 88,  5,  4],
    ["sample_jaydenortiz", "Jayden Ortiz",  6, null, 74,  8, 10],
    ["sample_sophiapatel", "Sophia Patel",  7, "Concepts of Studio Building", 96, 0, 1],
    ["sample_noahwhitfield","Noah Whitfield",7, null, 79,  6,  6],
    ["sample_chloedaniels","Chloe Daniels", 7, null, 85,  3,  5],
    ["sample_lucasmoreno", "Lucas Moreno",  7, null, 63, 22, 12],
    ["sample_zoekim",      "Zoe Kim",       7, "Concepts of Studio Building", 90, 2, 3],
    ["sample_owenhayes",   "Owen Hayes",    7, null, 77,  7,  9]
  ]';
  r jsonb; sid bigint; sched text[]; avg int; pa int; pt int; g int; p int; d date; roll float;
  ids jsonb := '{}';
begin
  perform setseed(0.42);
  for r in select * from jsonb_array_elements(roster) loop
    if exists (select 1 from students where roblox_user = r->>0) then continue; end if;
    sched := case when (r->>2)::int = 6 then s6 else s7 end;
    if r->>3 is not null then sched[5] := r->>3; end if;
    insert into students (roblox_user, discord_user, character, grade, schedule, enrolled_at)
      values (r->>0, 'sample data', r->>1, (r->>2)::int, to_jsonb(sched), '2026-12-07 22:00+00')
      returning id into sid;
    ids := ids || jsonb_build_object(r->>0, sid);
    avg := (r->>4)::int; pa := (r->>5)::int; pt := (r->>6)::int;

    -- grades: each class within about 8 points of the student's average
    for p in 1..6 loop
      g := least(100, greatest(40, avg + floor(random() * 17)::int - 8));
      insert into grades (id, student_id, term, period, course, grade, updated_by)
        values (sid || '|' || t || '|' || p, sid, t, p, sched[p], g, 'Sample data')
        on conflict (id) do nothing;
    end loop;

    -- attendance: every Monday-Thursday session since Founders Day
    for d in select dd::date from generate_series('2026-12-07'::date, '2026-12-17'::date, '1 day') dd
             where extract(isodow from dd) between 1 and 4 loop
      for p in 1..6 loop
        roll := random() * 100;
        insert into attendance (id, student_id, date, period, course, status, term, marked_by)
          values (sid || '|' || d || '|' || p, sid, d, p, sched[p],
                  case when roll < pa then 'A' when roll < pa + pt then 'T' else 'P' end, t, 'Sample data')
          on conflict (id) do nothing;
      end loop;
    end loop;
  end loop;

  if ids = '{}' then raise notice 'Sample students already exist; nothing added.'; return; end if;

  -- referrals
  insert into referrals (student_id, action, reason, source, created_by, created_at) values
    ((ids->>'sample_jaydenortiz')::bigint, 'Warning',   'Talking over the instructor during the Social Studies lesson.', 'Portal', 'Sample data', '2026-12-08 22:30+00'),
    ((ids->>'sample_jaydenortiz')::bigint, 'Detention', 'Repeated disruption after a warning; left assigned seat twice.', 'Portal', 'Sample data', '2026-12-15 22:40+00'),
    ((ids->>'sample_owenhayes')::bigint,   'Detention', 'Spamming chat during Psychology after being asked to stop.', 'Portal', 'Sample data', '2026-12-10 23:05+00'),
    ((ids->>'sample_masonbrooks')::bigint, 'Warning',   'Did not bring required materials (notebook tool) three sessions in a row.', 'Portal', 'Sample data', '2026-12-16 22:15+00'),
    ((ids->>'sample_lucasmoreno')::bigint, 'Warning',   'Left Pre-Algebra early without a pass.', 'Portal', 'Sample data', '2026-12-14 23:20+00');

  -- records waiting for principal review
  insert into reviews (kind, student_id, text, created_by, status, created_at) values
    ('note', (ids->>'sample_lucasmoreno')::bigint, 'Failing two core classes and missing many sessions. Recommend a weekly check-in with an advisor and a parent/guardian-style RP contact.', 'Sample data', 'Pending', '2026-12-16 23:00+00'),
    ('note', (ids->>'sample_sophiapatel')::bigint, 'Consistently top of class; recommend for the Honor Roll and a student leadership role.', 'Sample data', 'Pending', '2026-12-17 22:45+00');
  insert into reviews (kind, student_id, period, from_course, to_course, reason, created_by, status, created_at) values
    ('schedule', (ids->>'sample_noahwhitfield')::bigint, 5, 'Visual Art', 'Concepts of Studio Building', 'Student asked to switch electives; strong interest in building.', 'Sample data', 'Pending', '2026-12-15 23:10+00');

  -- advising meetings
  insert into meetings (student_id, topic, detail, preferred_time, place, advisor_pref, source, status, meet_at, meet_place, handled_by, reply, created_at) values
    ((ids->>'sample_lucasmoreno')::bigint, 'Grades or progress check', 'I am behind in Pre-Algebra and World History and want to know how to catch up.', 'Tuesday, before session', 'Either', 'Any advisor', 'Website', 'Requested', null, null, null, null, '2026-12-17 21:30+00'),
    ((ids->>'sample_chloedaniels')::bigint, 'Course selection or schedule change', 'New transfer student, want to check my classes line up with what I took before.', 'After any session', 'In-game advising office', 'Any advisor', 'Website', 'Scheduled', '2026-12-21T17:45', 'In-game advising office', 'Sample data', 'See you in the advising office after Monday''s session.', '2026-12-14 21:00+00'),
    ((ids->>'sample_avareyes')::bigint, 'Planning for next year', 'What do I need to do to take honors classes in 7th grade?', 'Any time', 'Discord voice call', 'Any advisor', 'Website', 'Completed', '2026-12-10T17:45', 'Discord voice call', 'Sample data', 'Talked through 7th grade options; Concepts of Studio Building is a good fit.', '2026-12-08 21:15+00');

  -- nurse's office
  insert into health_visits (student_id, concern, action, created_by, created_at) values
    ((ids->>'sample_harpernguyen')::bigint, 'Headache during Science.', 'Rested in nurse''s office', 'Sample data', '2026-12-09 22:50+00'),
    ((ids->>'sample_elijahcarter')::bigint, 'Scraped knee on the stairs between classes.', 'First aid, returned to class', 'Sample data', '2026-12-15 22:20+00'),
    ((ids->>'sample_masonbrooks')::bigint, 'Felt dizzy and left early.', 'Sent home (left session)', 'Sample data', '2026-12-16 23:30+00');

  -- transfer transcript for the new 7th grader
  insert into history (student_id, term, courses, att, transfer) values
    ((ids->>'sample_chloedaniels')::bigint, 'Transfer credit · Ridgecrest Middle (Roblox), 6th grade',
     '[{"c":"Foundations for Pre-Algebra","g":84,"h":false},{"c":"English Language Arts (6th)","g":90,"h":false},{"c":"Science (6th)","g":82,"h":false},{"c":"Social Studies","g":88,"h":false},{"c":"Foundations for MS French","g":79,"h":false},{"c":"Visual Art","g":95,"h":false}]',
     '{"P": 52, "T": 3, "A": 2}', true);

  raise notice 'Added % sample students.', (select count(*) from jsonb_object_keys(ids));
end $$;

-- REMOVE: to delete all sample data, select from the next line to the end and run it.
-- delete from grades        where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from attendance    where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from referrals     where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from reviews       where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from meetings      where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from health_visits where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from history       where student_id in (select id from students where roblox_user like 'sample\_%');
-- delete from students      where roblox_user like 'sample\_%';
