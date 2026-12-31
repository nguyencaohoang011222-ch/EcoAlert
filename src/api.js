// The only file that talks to Supabase.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

// sessionStorage keeps one account per tab, so a teacher and a parent can be open side by side.
const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storage: window.sessionStorage, storageKey: 'ecoalert.session' },
    })
  : null;

/** Returns the data of a Supabase answer, or throws an error people can read. */
function unwrap({ data, error }) {
  if (!error) return data;
  const offline = !navigator.onLine || /fetch|network/i.test(error.message);
  throw new Error(offline ? 'No connection. Please try again.' : error.message);
}

// ---------------------------------------------------------------- Account

/** The signed-in person ({ id, full_name, role }), or null. */
export async function getMe() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return unwrap(await supabase
    .from('profiles')
    .select('id, full_name, role')
    .eq('user_id', data.session.user.id)
    .maybeSingle());
}

export async function signIn(email, password) {
  unwrap(await supabase.auth.signInWithPassword({ email, password }));
  const me = await getMe();
  if (!me) {
    await signOut();
    throw new Error('This account is not set up yet. Choose "New teacher" or "Invited parent" to finish.');
  }
  return me;
}

/** Signs up, or signs in when the account exists, so a half-finished sign-up can simply be repeated. */
async function openAccount(email, password) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  if (data?.session) return;
  if (error?.code === 'signup_disabled') throw new Error('New accounts are switched off for this school.');
  if (error && error.code !== 'user_already_exists') unwrap({ error });

  const again = await supabase.auth.signInWithPassword({ email, password });
  if (!again.error) return;
  if (again.error.code === 'email_not_confirmed') {
    throw new Error('Open the confirmation link we sent to your email, then come back and press the button again.');
  }
  // Supabase does not say whether an address is taken while it asks for confirmation.
  if (again.error.code === 'invalid_credentials') {
    throw new Error('This email address already has an account with another password.');
  }
  unwrap(again);
}

async function join(email, password, register) {
  await openAccount(email, password);
  try {
    unwrap(await register());
    return await getMe();
  } catch (problem) {
    await signOut();
    throw problem;
  }
}

export const joinAsTeacher = (email, password, name) =>
  join(email, password, () => supabase.rpc('register_teacher', { p_name: name }));

export const joinAsParent = (email, password, code) =>
  join(email, password, () => supabase.rpc('accept_invite', { p_code: code }));

/** The demo accounts are shared by all visitors, so they cannot manage classes. */
export async function isDemo() {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session?.user.email?.endsWith('@ecoalert.test'));
}

export async function signOut() {
  // Local: signing out of one tab must not end the demo in someone else's.
  await supabase.auth.signOut({ scope: 'local' });
}

/** Calls back when the session ends: signed out elsewhere, expired, or the account was removed. */
export function onSignedOut(callback) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') callback();
  });
}

// ---------------------------------------------------------------- Reading (row level security decides what comes back)

export async function getClasses() {
  return unwrap(await supabase.from('classes').select('id, name').order('name'));
}

/** Students of a class with their status that day and the replies the teacher has not read. */
export async function getRoster(classId, date) {
  const students = unwrap(await supabase
    .from('students')
    .select('id, name, parent:profiles(full_name), attendance(status), messages(id)')
    .eq('class_id', classId)
    .eq('attendance.date', date)
    .eq('messages.sender', 'parent')
    .is('messages.read_at', null)
    .order('name'));
  return students.map((s) => ({
    id: s.id,
    name: s.name,
    parentName: s.parent.full_name,
    status: s.attendance[0]?.status ?? null,
    unread: s.messages.length,
  }));
}

/** Students of a class with their parents, for managing the class. */
export async function getStudents(classId) {
  const students = unwrap(await supabase
    .from('students')
    .select('id, name, parent:profiles(id, full_name, user_id)')
    .eq('class_id', classId)
    .order('name'));
  return students.map((s) => ({
    id: s.id,
    name: s.name,
    parentId: s.parent.id,
    parentName: s.parent.full_name,
    parentJoined: Boolean(s.parent.user_id),
  }));
}

/** Invitations nobody has used yet, as a Map of parent id to { email, code }. */
export async function getInvites() {
  const rows = unwrap(await supabase.from('invites').select('profile_id, email, code'));
  return new Map(rows.map((r) => [r.profile_id, r]));
}

/** The signed-in parent's children, with their status that day. */
export async function getChildren(date) {
  const students = unwrap(await supabase
    .from('students')
    .select('id, name, class:classes(name, teacher:profiles(full_name)), attendance(status), messages(id)')
    .eq('attendance.date', date)
    .neq('messages.sender', 'parent')
    .is('messages.read_at', null)
    .order('name'));
  return students.map((s) => ({
    id: s.id,
    name: s.name,
    className: s.class.name,
    teacherName: s.class.teacher.full_name,
    status: s.attendance[0]?.status ?? null,
    unread: s.messages.length,
  }));
}

/** Attendance between two dates, as a Map of date to status. */
export async function getHistory(studentId, from, to) {
  const rows = unwrap(await supabase
    .from('attendance')
    .select('date, status')
    .eq('student_id', studentId)
    .gte('date', from)
    .lte('date', to));
  return new Map(rows.map((r) => [r.date, r.status]));
}

/** The latest 200 messages of a conversation, oldest first. */
export async function getMessages(studentId) {
  const rows = unwrap(await supabase
    .from('messages')
    .select('id, sender, body, created_at, read_at')
    .eq('student_id', studentId)
    .order('id', { ascending: false })
    .limit(200));
  return rows.reverse();
}

// ---------------------------------------------------------------- Writing (database functions check who is calling)

/** Resolves to true when the parent was alerted. */
export async function setAttendance(studentId, date, status) {
  return unwrap(await supabase.rpc('set_attendance', { p_student: studentId, p_date: date, p_status: status }));
}

/** Resolves to the number of students marked. */
export async function markRestPresent(classId, date) {
  return unwrap(await supabase.rpc('mark_rest_present', { p_class: classId, p_date: date }));
}

export async function sendMessage(studentId, body) {
  unwrap(await supabase.rpc('send_message', { p_student: studentId, p_body: body }));
}

export async function markRead(studentId) {
  unwrap(await supabase.rpc('mark_read', { p_student: studentId }));
}

/** Resolves to the id of the new class. */
export async function createClass(name) {
  return unwrap(await supabase.rpc('create_class', { p_name: name }));
}

export async function addStudent(classId, name, parentName, parentEmail) {
  unwrap(await supabase.rpc('add_student', {
    p_class: classId, p_name: name, p_parent_name: parentName, p_parent_email: parentEmail,
  }));
}

export async function removeStudent(studentId) {
  unwrap(await supabase.rpc('remove_student', { p_student: studentId }));
}

// ---------------------------------------------------------------- Live updates

/** Calls onChange after every change this person may see, and onStatus(true | false) as the connection comes and goes. */
export async function subscribe(onChange, onStatus) {
  await supabase.realtime.setAuth(); // the channel needs the session before it joins
  supabase
    .channel('school')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
    .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
}
