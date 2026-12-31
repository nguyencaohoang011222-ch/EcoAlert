-- Real accounts: teachers sign up, create classes, and invite parents by email.
-- Run once in the Supabase SQL Editor, after schema.sql. It keeps the data that is already there.
--
-- An invitation is a secret code tied to one email address. The parent joins with both, so typing
-- somebody's address into the sign-up form is never enough to read about a child.

-- Two teachers may both have a "Grade 5A".
alter table public.classes drop constraint classes_name_key;
alter table public.classes add constraint classes_name_per_teacher unique (teacher_id, name);

-- Exists until the parent joins.
create table public.invites (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  email      text not null,
  code       text not null unique
);

-- ---------------------------------------------------------------- Who is who

create function private.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users where id = (select auth.uid())
$$;

create function private.teaches_child_of(p_parent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.students s
    join public.classes c on c.id = s.class_id
    where s.parent_id = p_parent and c.teacher_id = private.me()
  )
$$;

-- The caller's profile, if that person may manage classes. The password of the demo accounts is public,
-- so nobody may store a real family's address there.
create function private.managing_teacher() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid;
begin
  select id into v_me from public.profiles where user_id = (select auth.uid()) and role = 'teacher';
  if v_me is null then
    raise exception 'Only a teacher can do this';
  end if;
  if private.my_email() like '%@ecoalert.test' then
    raise exception 'The demo account is shared. Create your own teacher account to do this';
  end if;
  return v_me;
end
$$;

-- Trims a name, or refuses it.
create function private.clean_name(p_name text, p_what text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception '% needs 1 to 80 characters', p_what;
  end if;
  return v_name;
end
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;
create policy "own invitations" on public.invites for select to authenticated using (private.teaches_child_of(profile_id));

-- ---------------------------------------------------------------- Joining

-- Turns a new account into a teacher. Doing it twice is harmless.
create function public.register_teacher(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first';
  end if;
  select role into v_role from public.profiles where user_id = (select auth.uid());
  if v_role = 'teacher' then
    return;
  elsif v_role is not null then
    raise exception 'This account already belongs to a parent';
  end if;
  insert into public.profiles (user_id, full_name, role)
  values ((select auth.uid()), private.clean_name(p_name, 'Your name'), 'teacher');
end
$$;

-- Links the caller to the children they were invited for. A parent who already has an account
-- gets the new child next to the others.
create function public.accept_invite(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_invited uuid;
  v_me      uuid := private.me();
begin
  delete from public.invites
  where code = upper(btrim(coalesce(p_code, ''))) and email = private.my_email()
  returning profile_id into v_invited;
  if v_invited is null then
    raise exception 'This invitation code does not belong to this email address, or was already used';
  end if;

  if v_me is null then
    update public.profiles set user_id = (select auth.uid()) where id = v_invited;
    return;
  end if;
  if (select role from public.profiles where id = v_me) <> 'parent' then
    raise exception 'This account already belongs to a teacher';
  end if;
  update public.students set parent_id = v_me where parent_id = v_invited;
  delete from public.profiles where id = v_invited;
end
$$;

-- ---------------------------------------------------------------- Managing a class

create function public.create_class(p_name text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := private.managing_teacher();
  v_name text := private.clean_name(p_name, 'The class name');
  v_id   bigint;
begin
  if (select count(*) from public.classes where teacher_id = v_me) >= 20 then
    raise exception 'A teacher can have up to 20 classes';
  end if;
  insert into public.classes (name, teacher_id) values (v_name, v_me)
  on conflict do nothing returning id into v_id;
  if v_id is null then
    raise exception 'You already have a class called %', v_name;
  end if;
  return v_id;
end
$$;

-- Adds a student and, unless this teacher already knows the parent, an invitation for that address.
create function public.add_student(p_class bigint, p_name text, p_parent_name text, p_parent_email text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me     uuid := private.managing_teacher();
  v_name   text := private.clean_name(p_name, 'The student name');
  v_email  text := lower(btrim(coalesce(p_parent_email, '')));
  v_parent uuid;
  v_id     bigint;
begin
  if not exists (select 1 from public.classes where id = p_class and teacher_id = v_me) then
    raise exception 'This is not your class';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address for the parent';
  end if;
  if (select count(*) from public.students where class_id = p_class) >= 60 then
    raise exception 'A class can have up to 60 students';
  end if;

  -- A brother or sister. Only this teacher's own families are searched: an address used elsewhere
  -- in the school gets an invitation like any other, and the parent decides.
  select s.parent_id into v_parent
  from public.students s
  join public.classes c on c.id = s.class_id
  join public.profiles p on p.id = s.parent_id
  left join auth.users u on u.id = p.user_id
  left join public.invites i on i.profile_id = p.id
  where c.teacher_id = v_me and v_email in (lower(u.email), i.email)
  limit 1;

  if v_parent is null then
    insert into public.profiles (full_name, role)
    values (private.clean_name(p_parent_name, 'The parent name'), 'parent') returning id into v_parent;
    insert into public.invites (profile_id, email, code)
    values (v_parent, v_email, upper(left(replace(gen_random_uuid()::text, '-', ''), 12)));
  end if;
  insert into public.students (name, class_id, parent_id) values (v_name, p_class, v_parent) returning id into v_id;
  return v_id;
end
$$;

-- Deletes a student with their attendance and messages, and an invitation nobody needs any more.
create function public.remove_student(p_student bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me     uuid := private.managing_teacher();
  v_parent uuid;
begin
  delete from public.students s using public.classes c
  where s.id = p_student and c.id = s.class_id and c.teacher_id = v_me
  returning s.parent_id into v_parent;
  if v_parent is null then
    raise exception 'This is not your student';
  end if;
  delete from public.profiles p
  where p.id = v_parent and p.user_id is null
    and not exists (select 1 from public.students where parent_id = p.id);
end
$$;

revoke execute on function
  public.register_teacher(text),
  public.accept_invite(text),
  public.create_class(text),
  public.add_student(bigint, text, text, text),
  public.remove_student(bigint)
from public, anon;
grant execute on function
  public.register_teacher(text),
  public.accept_invite(text),
  public.create_class(text),
  public.add_student(bigint, text, text, text),
  public.remove_student(bigint)
to authenticated;
