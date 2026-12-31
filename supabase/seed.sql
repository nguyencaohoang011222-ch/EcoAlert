-- Demo data (all names are fictional). Run after schema.sql, once the demo accounts exist
-- under Authentication > Users. Run it again at any time to reset the demo.
--
-- It first deletes everything that belongs to the demo accounts. Real accounts are left alone.

do $$
declare
  -- Decides which day is "today" and the clock times in the sample conversation.
  v_zone    constant text := 'Asia/Ho_Chi_Minh';
  v_today   constant date := (now() at time zone v_zone)::date;
  v_demo    uuid[];
  v_old     uuid[];
  v_teacher uuid;
  v_marie   uuid;
  v_david   uuid;
  v_sofia   uuid;
  v_james   uuid;
  v_amina   uuid;
  v_5a      bigint;
  v_6b      bigint;
  v_lucas   bigint;
  v_day     date;
begin
  if (select count(*) from auth.users
      where email in ('teacher@ecoalert.test', 'marie@ecoalert.test', 'david@ecoalert.test')) < 3 then
    raise exception 'Create the three demo accounts first (see README.md, step 3)';
  end if;

  select array_agg(p.id) into v_demo
  from public.profiles p join auth.users u on u.id = p.user_id where u.email like '%@ecoalert.test';
  -- Their classes' parents without an account go too.
  select v_demo || array_agg(distinct p.id) into v_old
  from public.students s
  join public.classes c on c.id = s.class_id
  join public.profiles p on p.id = s.parent_id
  where c.teacher_id = any (v_demo) and p.user_id is null;
  delete from public.students s using public.classes c
    where c.id = s.class_id and (c.teacher_id = any (v_demo) or s.parent_id = any (v_demo));
  delete from public.classes where teacher_id = any (v_demo);
  delete from public.profiles where id = any (v_old);

  insert into public.profiles (user_id, full_name, role)
    select id, 'Claire Dubois', 'teacher' from auth.users where email = 'teacher@ecoalert.test' returning id into v_teacher;
  insert into public.profiles (user_id, full_name, role)
    select id, 'Marie Laurent', 'parent' from auth.users where email = 'marie@ecoalert.test' returning id into v_marie;
  insert into public.profiles (user_id, full_name, role)
    select id, 'David Nguyen', 'parent' from auth.users where email = 'david@ecoalert.test' returning id into v_david;
  -- Parents who have not opened an account yet.
  insert into public.profiles (full_name, role) values ('Sofia Martin', 'parent') returning id into v_sofia;
  insert into public.profiles (full_name, role) values ('James Carter', 'parent') returning id into v_james;
  insert into public.profiles (full_name, role) values ('Amina Diallo', 'parent') returning id into v_amina;

  insert into public.classes (name, teacher_id) values ('Grade 5A', v_teacher) returning id into v_5a;
  insert into public.classes (name, teacher_id) values ('Grade 6B', v_teacher) returning id into v_6b;

  insert into public.students (name, class_id, parent_id) values ('Lucas Laurent', v_5a, v_marie) returning id into v_lucas;
  insert into public.students (name, class_id, parent_id) values
    ('Emma Nguyen', v_5a, v_david),
    ('Noah Martin', v_5a, v_sofia),
    ('Olivia Carter', v_5a, v_james),
    ('Yanis Diallo', v_5a, v_amina),
    ('Chloe Laurent', v_6b, v_marie),
    ('Liam Nguyen', v_6b, v_david),
    ('Ines Diallo', v_6b, v_amina),
    ('Mia Carter', v_6b, v_james);

  -- School days of the last six weeks. Today stays empty: taking attendance is the demo.
  insert into public.attendance (student_id, date, status)
  select s.id, d::date,
    case (s.id * 5 + extract(doy from d)::int) % 19 when 3 then 'late' when 11 then 'absent' else 'present' end
  from public.students s
  cross join generate_series(v_today - 42, v_today - 1, interval '1 day') d
  where extract(isodow from d) < 6;

  -- One finished conversation, so the thread is not empty.
  v_day := v_today - 7;
  while extract(isodow from v_day) > 5 loop
    v_day := v_day - 1;
  end loop;
  insert into public.attendance (student_id, date, status) values (v_lucas, v_day, 'late')
    on conflict (student_id, date) do update set status = 'late';
  insert into public.messages (student_id, sender, body, created_at, read_at) values
    (v_lucas, 'system', format('Lucas Laurent arrived late on %s.', to_char(v_day, 'FMDay, FMDD FMMonth')), (v_day + time '08:20') at time zone v_zone, (v_day + time '08:24') at time zone v_zone),
    (v_lucas, 'parent', 'Sorry, the bus was late this morning.', (v_day + time '08:25') at time zone v_zone, (v_day + time '08:31') at time zone v_zone),
    (v_lucas, 'teacher', 'No problem, thank you for telling us.', (v_day + time '08:32') at time zone v_zone, (v_day + time '08:40') at time zone v_zone);
end
$$;
