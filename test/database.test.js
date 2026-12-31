// Runs the real schema.sql and seed.sql on an in-memory Postgres, with a stand-in for the parts
// Supabase provides (auth schema, roles, default grants, realtime publication).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const sql = (name) => readFileSync(new URL(`../supabase/${name}`, import.meta.url), 'utf8');
const ID = {
  teacher: '00000000-0000-0000-0000-000000000001',
  marie: '00000000-0000-0000-0000-000000000002',
  david: '00000000-0000-0000-0000-000000000003',
  stranger: '00000000-0000-0000-0000-000000000004',
  anna: '00000000-0000-0000-0000-000000000005', // a real teacher
  paul: '00000000-0000-0000-0000-000000000006', // a real parent
  ben: '00000000-0000-0000-0000-000000000007', // another real teacher
};
const TABLES = ['profiles', 'classes', 'students', 'attendance', 'messages', 'invites'];
let db;
let lucas; // Marie's child
let emma; // David's child
let today;

/** Runs a query the way the API would: as a role, with the caller's id. */
async function as(who, query, params = []) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ID[who] ?? '']);
  await db.exec(`set role ${who === 'anon' ? 'anon' : 'authenticated'}`);
  try {
    return (await db.query(query, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

const mark = (who, student, status, date = today) =>
  as(who, 'select public.set_attendance($1, $2, $3) as alerted', [student, date, status]).then((rows) => rows[0].alerted);
const thread = async (student) =>
  (await db.query('select sender, body, read_at from public.messages where student_id = $1 order by id', [student])).rows;

before(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values
      ('${ID.teacher}', 'teacher@ecoalert.test'), ('${ID.marie}', 'marie@ecoalert.test'),
      ('${ID.david}', 'david@ecoalert.test'), ('${ID.stranger}', 'stranger@ecoalert.test'),
      ('${ID.anna}', 'anna@example.com'), ('${ID.paul}', 'paul@example.com'), ('${ID.ben}', 'ben@example.com');
  `);
  await db.exec(sql('schema.sql'));
  await db.exec(sql('accounts.sql'));
});

// The seed also has to work as a reset, so every test starts from it.
beforeEach(async () => {
  await db.exec('truncate public.invites, public.messages, public.attendance, public.students, public.classes, public.profiles');
  await db.exec(sql('seed.sql'));
  const find = async (name) => (await db.query('select id from public.students where name = $1', [name])).rows[0].id;
  lucas = await find('Lucas Laurent');
  emma = await find('Emma Nguyen');
  // The same day the seed leaves empty.
  today = (await db.query("select (now() at time zone 'Asia/Ho_Chi_Minh')::date::text as d")).rows[0].d;
});

test('an absence alerts the parent once, and a correction follows a mistake', async () => {
  const before = (await thread(lucas)).length;
  assert.equal(await mark('teacher', lucas, 'absent'), true);
  assert.equal(await mark('teacher', lucas, 'absent'), false);
  assert.equal(await mark('teacher', lucas, 'present'), true);
  const added = (await thread(lucas)).slice(before);
  assert.deepEqual(added.map((m) => m.sender), ['system', 'system']);
  assert.match(added[0].body, /marked absent/);
  assert.match(added[1].body, /^Correction/);
});

test('present sends nothing', async () => {
  assert.equal(await mark('teacher', emma, 'present'), false);
  assert.equal((await thread(emma)).length, 0);
});

test('mark rest present keeps what was already chosen', async () => {
  await mark('teacher', lucas, 'absent');
  const [{ n }] = await as('teacher',
    'select public.mark_rest_present((select id from public.classes where name = $1), $2) as n', ['Grade 5A', today]);
  assert.equal(n, 4);
  const [row] = await as('teacher', 'select status from public.attendance where student_id = $1 and date = $2', [lucas, today]);
  assert.equal(row.status, 'absent');
});

test('a parent sees only their own children', async () => {
  await mark('teacher', emma, 'absent');
  const names = (await as('marie', 'select name from public.students order by name')).map((s) => s.name);
  assert.deepEqual(names, ['Chloe Laurent', 'Lucas Laurent']);
  for (const table of ['attendance', 'messages']) {
    assert.equal((await as('marie', `select 1 from public.${table} where student_id = $1`, [emma])).length, 0, table);
  }
  const people = (await as('marie', 'select full_name from public.profiles order by full_name')).map((p) => p.full_name);
  assert.deepEqual(people, ['Claire Dubois', 'Marie Laurent']);
});

test('a parent cannot act for someone else', async () => {
  await assert.rejects(mark('marie', lucas, 'present'), /Only the class teacher/);
  await assert.rejects(
    as('marie', 'select public.mark_rest_present((select min(id) from public.classes), $1)', [today]), /Only the class teacher/);
  await assert.rejects(as('marie', 'select public.send_message($1, $2)', [emma, 'hello']), /cannot write/);
  await assert.rejects(as('marie', 'select public.mark_read($1)', [emma]), /cannot open/);
});

test('an account without a profile sees nothing and can do nothing', async () => {
  for (const table of TABLES) {
    assert.equal((await as('stranger', `select 1 from public.${table}`)).length, 0, table);
  }
  await assert.rejects(mark('stranger', lucas, 'absent'), /Only the class teacher/);
  await assert.rejects(as('stranger', 'select public.send_message($1, $2)', [lucas, 'hi']), /cannot write/);
});

test('signed-out visitors are refused everywhere', async () => {
  for (const table of TABLES) {
    await assert.rejects(as('anon', `select 1 from public.${table}`), /permission denied/, table);
  }
  await assert.rejects(mark('anon', lucas, 'absent'), /permission denied/);
  await assert.rejects(as('anon', 'select public.send_message($1, $2)', [lucas, 'hi']), /permission denied/);
});

test('nobody can write to the tables directly', async () => {
  for (const who of ['teacher', 'marie']) {
    await assert.rejects(
      as(who, "insert into public.messages (student_id, sender, body) values ($1, 'system', 'fake')", [lucas]),
      /permission denied/);
    await assert.rejects(as(who, 'update public.attendance set status = $1', ['present']), /permission denied/);
    await assert.rejects(as(who, 'delete from public.messages'), /permission denied/);
    await assert.rejects(as(who, "update public.profiles set role = 'teacher'"), /permission denied/);
  }
});

test('the sender comes from the account, and reading marks only the other side', async () => {
  await mark('teacher', lucas, 'absent');
  await as('marie', 'select public.send_message($1, $2)', [lucas, '  He is sick.  ']);
  await as('marie', 'select public.mark_read($1)', [lucas]);
  let [alert, reply] = (await thread(lucas)).slice(-2);
  assert.ok(alert.read_at);
  assert.deepEqual([reply.sender, reply.body, reply.read_at], ['parent', 'He is sick.', null]);

  await as('teacher', 'select public.mark_read($1)', [lucas]);
  [, reply] = (await thread(lucas)).slice(-2);
  assert.ok(reply.read_at);
});

test('bad input is refused', async () => {
  await assert.rejects(mark('teacher', lucas, 'sleeping'), /Unknown status/);
  await assert.rejects(mark('teacher', lucas, null), /Unknown status/);
  await assert.rejects(mark('teacher', lucas, 'absent', '2999-01-01'), /future date/);
  await assert.rejects(as('marie', 'select public.send_message($1, $2)', [lucas, ' \n ']), /1 to 500/);
  await assert.rejects(as('marie', 'select public.send_message($1, $2)', [lucas, 'x'.repeat(501)]), /1 to 500/);
});

// ---------------------------------------------------------------- Real accounts

/** Signs a teacher up with one class and returns its id. */
async function newClass(who, name = 'Grade 1') {
  await as(who, 'select public.register_teacher($1)', [`Teacher ${who}`]);
  return (await as(who, 'select public.create_class($1) as id', [name]))[0].id;
}
const addStudent = (who, classId, name, email = 'Paul@Example.com ') =>
  as(who, 'select public.add_student($1, $2, $3, $4) as id', [classId, name, 'Paul Roy', email]).then((rows) => rows[0].id);
const invites = (who) => as(who, 'select * from public.invites');
const accept = (who, code) => as(who, 'select public.accept_invite($1)', [code]);
const studentsOf = async (who) => (await as(who, 'select name from public.students order by name')).map((s) => s.name);

test('a parent joins with the invitation code and hears about an absence', async () => {
  const student = await addStudent('anna', await newClass('anna'), 'Zoe Roy');
  const [invite] = await invites('anna');
  assert.equal(invite.email, 'paul@example.com');
  await accept('paul', ` ${invite.code.toLowerCase()} `);
  assert.deepEqual(await studentsOf('paul'), ['Zoe Roy']);
  assert.equal((await invites('anna')).length, 0);
  assert.equal(await mark('anna', student, 'absent'), true);
  assert.equal((await as('paul', 'select 1 from public.messages')).length, 1);
  await as('paul', 'select public.send_message($1, $2)', [student, 'She is ill.']);
});

test('neither the code nor the address is enough alone, and a code works once', async () => {
  await addStudent('anna', await newClass('anna'), 'Zoe Roy');
  const [{ code }] = await invites('anna');
  await assert.rejects(accept('stranger', code), /does not belong/);
  await assert.rejects(accept('paul', 'AAAAAAAAAAAA'), /does not belong/);
  await assert.rejects(accept('paul', null), /does not belong/);
  await accept('paul', code);
  await assert.rejects(accept('paul', code), /already used/);
  await assert.rejects(accept('anon', code), /permission denied/);
});

test('siblings share one invitation, and a second teacher needs a new one', async () => {
  const classId = await newClass('anna');
  await addStudent('anna', classId, 'Zoe Roy');
  await addStudent('anna', classId, 'Max Roy');
  assert.equal((await invites('anna')).length, 1);
  await accept('paul', (await invites('anna'))[0].code);
  await addStudent('anna', classId, 'Leo Roy');
  assert.equal((await invites('anna')).length, 0);

  await addStudent('ben', await newClass('ben'), 'Kim Roy'); // the same class name is fine
  assert.deepEqual(await studentsOf('paul'), ['Leo Roy', 'Max Roy', 'Zoe Roy']);
  await accept('paul', (await invites('ben'))[0].code);
  assert.deepEqual(await studentsOf('paul'), ['Kim Roy', 'Leo Roy', 'Max Roy', 'Zoe Roy']);
});

test('teachers cannot touch or see each other\'s classes', async () => {
  const classId = await newClass('anna');
  const student = await addStudent('anna', classId, 'Zoe Roy');
  await newClass('ben');
  assert.deepEqual(await studentsOf('ben'), []);
  assert.equal((await invites('ben')).length, 0);
  await assert.rejects(addStudent('ben', classId, 'Eve'), /not your class/);
  await assert.rejects(as('ben', 'select public.remove_student($1)', [student]), /not your student/);
});

test('an account has one role, and only real teachers manage classes', async () => {
  const classId = await newClass('anna');
  await addStudent('anna', classId, 'Zoe Roy');
  await addStudent('anna', classId, 'Ann Self', 'anna@example.com');
  const codes = await invites('anna');
  await assert.rejects(accept('anna', codes.find((i) => i.email === 'anna@example.com').code), /belongs to a teacher/);
  await accept('paul', codes.find((i) => i.email === 'paul@example.com').code);
  await assert.rejects(as('paul', 'select public.register_teacher($1)', ['Paul']), /belongs to a parent/);
  await assert.rejects(as('paul', 'select public.create_class($1)', ['X']), /Only a teacher/);
  await assert.rejects(as('teacher', 'select public.create_class($1)', ['X']), /demo account is shared/);
  await assert.rejects(as('teacher', 'select public.remove_student($1)', [lucas]), /demo account is shared/);
  await assert.rejects(as('anon', 'select public.register_teacher($1)', ['X']), /permission denied/);
});

test('bad class and student details are refused', async () => {
  const classId = await newClass('anna');
  await assert.rejects(as('anna', 'select public.create_class($1)', [' Grade  1 ']), /already have/);
  await assert.rejects(as('anna', 'select public.create_class($1)', ['  ']), /1 to 80/);
  await assert.rejects(addStudent('anna', classId, ''), /1 to 80/);
  await assert.rejects(addStudent('anna', classId, 'Zoe', 'not an email'), /valid email/);
});

test('removing a student takes the unused invitation along, but not a sibling\'s', async () => {
  const classId = await newClass('anna');
  const zoe = await addStudent('anna', classId, 'Zoe Roy');
  const max = await addStudent('anna', classId, 'Max Roy');
  await as('anna', 'select public.remove_student($1)', [zoe]);
  assert.equal((await invites('anna')).length, 1);
  await as('anna', 'select public.remove_student($1)', [max]);
  assert.equal((await db.query('select 1 from public.invites')).rows.length, 0);
  assert.equal((await db.query("select 1 from public.profiles where full_name = 'Paul Roy'")).rows.length, 0);
});

test('resetting the demo keeps real accounts', async () => {
  await addStudent('anna', await newClass('anna'), 'Zoe Roy');
  await db.exec(sql('seed.sql'));
  assert.deepEqual(await studentsOf('anna'), ['Zoe Roy']);
  assert.equal((await db.query('select 1 from public.students')).rows.length, 10);
  assert.equal((await db.query('select 1 from public.profiles')).rows.length, 8);
});
