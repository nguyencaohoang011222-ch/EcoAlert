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
};
const TABLES = ['profiles', 'classes', 'students', 'attendance', 'messages'];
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
      ('${ID.david}', 'david@ecoalert.test'), ('${ID.stranger}', 'stranger@ecoalert.test');
  `);
  await db.exec(sql('schema.sql'));
});

// The seed also has to work as a reset, so every test starts from it.
beforeEach(async () => {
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
    as('marie', 'select public.mark_rest_present(1, $1)', [today]), /Only the class teacher/);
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
