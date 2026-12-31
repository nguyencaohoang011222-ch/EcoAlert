-- EcoAlert database. Run once in the Supabase SQL Editor of a new project.
--
-- Security model: signed-in people can only READ rows about their own class or children
-- (row level security). Every WRITE goes through a function below that checks who is calling.

-- ---------------------------------------------------------------- Tables

-- A person at the school. user_id is empty until that person has an account.
create table public.profiles (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid unique references auth.users (id) on delete set null,
  full_name text not null,
  role      text not null check (role in ('teacher', 'parent'))
);

create table public.classes (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  teacher_id uuid not null references public.profiles (id)
);

create table public.students (
  id        bigint generated always as identity primary key,
  name      text not null,
  class_id  bigint not null references public.classes (id),
  parent_id uuid not null references public.profiles (id)
);

-- One record per student per day.
create table public.attendance (
  id         bigint generated always as identity primary key,
  student_id bigint not null references public.students (id) on delete cascade,
  date       date not null,
  status     text not null check (status in ('present', 'late', 'absent')),
  unique (student_id, date)
);

-- sender 'system' = automatic alert; 'teacher' and 'parent' = written by a person.
create table public.messages (
  id         bigint generated always as identity primary key,
  student_id bigint not null references public.students (id) on delete cascade,
  sender     text not null check (sender in ('system', 'teacher', 'parent')),
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);

create index students_by_class on public.students (class_id);
create index students_by_parent on public.students (parent_id);
create index messages_by_student on public.messages (student_id, id);

-- ---------------------------------------------------------------- Who is who

-- Helpers live outside the public schema, so the API does not expose them.
create schema private;
grant usage on schema private to authenticated;

-- The caller's profile.
create function private.me() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where user_id = (select auth.uid())
$$;

-- How the caller is related to a student: 'teacher', 'parent', or null for a stranger.
create function private.relation(p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when c.teacher_id = private.me() then 'teacher'
    when s.parent_id = private.me() then 'parent'
  end
  from public.students s
  join public.classes c on c.id = s.class_id
  where s.id = p_student
$$;

create function private.can_see_class(p_class bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.classes where id = p_class and teacher_id = private.me())
      or exists (select 1 from public.students where class_id = p_class and parent_id = private.me())
$$;

-- Teachers see the parents of their students; parents see their children's teachers.
create function private.can_see_profile(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_profile = private.me() or exists (
    select 1
    from public.students s
    join public.classes c on c.id = s.class_id
    where (c.teacher_id = private.me() and s.parent_id = p_profile)
       or (s.parent_id = private.me() and c.teacher_id = p_profile)
  )
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------- Reading

alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.attendance enable row level security;
alter table public.messages enable row level security;

revoke all on public.profiles, public.classes, public.students, public.attendance, public.messages
  from anon, authenticated;
grant select on public.profiles, public.classes, public.students, public.attendance, public.messages
  to authenticated;

create policy "own circle" on public.profiles for select to authenticated using (private.can_see_profile(id));
create policy "own classes" on public.classes for select to authenticated using (private.can_see_class(id));
create policy "own students" on public.students for select to authenticated using (private.relation(id) is not null);
create policy "own attendance" on public.attendance for select to authenticated using (private.relation(student_id) is not null);
create policy "own messages" on public.messages for select to authenticated using (private.relation(student_id) is not null);

-- ---------------------------------------------------------------- Writing

-- Saves a status and, in the same transaction, alerts the parent when there is something to tell.
-- Returns true when an alert was sent.
create function public.set_attendance(p_student bigint, p_date date, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_name     text;
  v_previous text;
  v_day      text := to_char(p_date, 'FMDay, FMDD FMMonth');
  v_alert    text;
begin
  if private.relation(p_student) is distinct from 'teacher' then
    raise exception 'Only the class teacher can take attendance';
  end if;
  if p_status is null or p_status not in ('present', 'late', 'absent') then
    raise exception 'Unknown status';
  end if;
  -- One day of slack: "today" can already be tomorrow in the teacher's time zone.
  if p_date is null or p_date > current_date + 1 then
    raise exception 'Attendance cannot be taken for a future date';
  end if;

  -- The lock makes two quick changes for one student wait for each other.
  select name into v_name from public.students where id = p_student for update;
  select status into v_previous from public.attendance where student_id = p_student and date = p_date;
  if v_previous = p_status then
    return false; -- the same choice twice must not alert twice
  end if;

  insert into public.attendance (student_id, date, status) values (p_student, p_date, p_status)
  on conflict (student_id, date) do update set status = excluded.status;

  v_alert := case
    when p_status = 'absent' then format('%s was marked absent on %s. Please tell us why.', v_name, v_day)
    when p_status = 'late' then format('%s arrived late on %s.', v_name, v_day)
    when v_previous is not null then format('Correction: %s is marked present on %s.', v_name, v_day)
  end;
  if v_alert is null then
    return false;
  end if;
  insert into public.messages (student_id, sender, body) values (p_student, 'system', v_alert);
  return true;
end
$$;

-- Marks every student without a status as present. Returns how many were changed.
create function public.mark_rest_present(p_class bigint, p_date date) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not exists (select 1 from public.classes where id = p_class and teacher_id = private.me()) then
    raise exception 'Only the class teacher can take attendance';
  end if;
  if p_date is null or p_date > current_date + 1 then
    raise exception 'Attendance cannot be taken for a future date';
  end if;
  insert into public.attendance (student_id, date, status)
  select id, p_date, 'present' from public.students where class_id = p_class
  on conflict (student_id, date) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- The sender comes from the caller's account, never from the request, so it cannot be forged.
create function public.send_message(p_student bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_relation text := private.relation(p_student);
  v_body     text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if v_relation is null then
    raise exception 'You cannot write in this conversation';
  end if;
  if char_length(v_body) not between 1 and 500 then
    raise exception 'A message needs 1 to 500 characters';
  end if;
  insert into public.messages (student_id, sender, body) values (p_student, v_relation, v_body);
end
$$;

-- Marks what the other side wrote as read.
create function public.mark_read(p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_relation text := private.relation(p_student);
begin
  if v_relation is null then
    raise exception 'You cannot open this conversation';
  end if;
  update public.messages set read_at = now()
  where student_id = p_student
    and read_at is null
    and (sender = 'parent') = (v_relation = 'teacher');
end
$$;

revoke execute on function
  public.set_attendance(bigint, date, text),
  public.mark_rest_present(bigint, date),
  public.send_message(bigint, text),
  public.mark_read(bigint)
from public, anon;
grant execute on function
  public.set_attendance(bigint, date, text),
  public.mark_rest_present(bigint, date),
  public.send_message(bigint, text),
  public.mark_read(bigint)
to authenticated;

-- ---------------------------------------------------------------- Live updates

alter publication supabase_realtime add table public.attendance, public.messages;
