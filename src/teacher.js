import './styles/index.css';
import * as api from './api.js';
import { createManager } from './manage.js';
import { createChat } from './ui/chat.js';
import { addDays, relativeDay, today } from './ui/dates.js';
import { $, fadeEnds, firstName, h, initials, setText, syncList } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { liveRefresh, openShell, setUnread } from './ui/shell.js';
import { renderTally } from './ui/tally.js';
import { toast } from './ui/toast.js';

const STATUSES = [['present', 'Present'], ['late', 'Late'], ['absent', 'Absent']];

await openShell('teacher');

let classes = [];
let classId = null;
let pickedDate = null; // null follows today, also past midnight
const rosters = new Map(); // per class and day, so going back to one is instant
let students = null; // the roster on screen; null while it loads for the first time
let selectedId = null;
const pending = new Map(); // choices shown at once, while the database is still saving them
const queues = new Map(); // one save after another per student, so the last choice wins

const date = () => pickedDate ?? today();
const rosterKey = () => `${classId} ${date()}`;
const pendingKey = (student) => `${student.id} ${date()}`;
const statusOf = (student) => pending.get(pendingKey(student))?.status ?? student.status;

const chat = createChat({ viewer: 'teacher', onChange: () => refresh() });
const roster = $('#roster');
fadeEnds(roster);

// ---------------------------------------------------------------- Classes and students

function openClass(id) {
  if (classId === id) return;
  classId = id;
  selectedId = null;
  students = rosters.get(rosterKey()) ?? null;
  chat.select(null);
  render();
  refresh();
}

const manager = createManager({
  async onChange(newId) {
    if (newId) {
      classes = await api.getClasses();
      openClass(newId);
    }
    rosters.clear();
    await refresh();
    // A removed student must not keep an open conversation.
    if (selectedId && !students?.some((s) => s.id === selectedId)) {
      selectedId = null;
      chat.select(null);
    }
  },
});
const people = $('#people');
people.append(icon('people'));
people.onclick = () => manager.students(classes.find((c) => c.id === classId));
const newClass = $('#new-class');
newClass.append(icon('plus'));
newClass.onclick = () => manager.newClass();
const start = $('#start');
start.onclick = () => (classId ? people : newClass).click();

// ---------------------------------------------------------------- Day

const previousDay = h('button', { type: 'button', class: 'icon-button tactile', 'aria-label': 'Previous day' }, icon('left'));
const nextDay = h('button', { type: 'button', class: 'icon-button tactile', 'aria-label': 'Next day' }, icon('right'));
const dayName = h('span', {});
const dayInput = h('input', { type: 'date', 'aria-label': 'Date' });
$('#days').append(previousDay, h('label', { class: 'day-pick tactile' }, dayName, dayInput), nextDay);

function goTo(day) {
  pickedDate = !day || day >= today() ? null : day;
  students = rosters.get(rosterKey()) ?? null; // never another day's choices under this date
  render();
  refresh();
}
previousDay.onclick = () => goTo(addDays(date(), -1));
nextDay.onclick = () => goTo(addDays(date(), 1));
dayInput.onchange = () => goTo(dayInput.value);
// The native field is invisible under the day's name; a click anywhere on it opens the calendar.
dayInput.onclick = () => {
  try {
    dayInput.showPicker();
  } catch {} // not supported: typing in the field still works
};

// ---------------------------------------------------------------- Attendance

async function choose(student, status) {
  if (statusOf(student) === status) return;
  const key = pendingKey(student);
  const day = date();
  const choice = { status };
  const hadStatus = Boolean(statusOf(student));
  pending.set(key, choice);
  render();

  const save = (queues.get(student.id) ?? Promise.resolve()).then(() => api.setAttendance(student.id, day, status));
  queues.set(student.id, save.catch(() => {}));
  try {
    if (await save) {
      const news = status === 'present' && hadStatus ? 'Correction' : 'Alert';
      toast(`${news} sent to ${student.parentName}`, status === 'present' ? 'done' : status);
    }
    await refresh();
  } catch (error) {
    toast(`${firstName(student.name)} was not saved. ${error.message}`, 'error');
  } finally {
    if (pending.get(key) === choice) pending.delete(key);
    render();
  }
}

const rest = $('#rest');
rest.onclick = async () => {
  rest.disabled = true;
  try {
    const count = await api.markRestPresent(classId, date());
    await refresh();
    if (count) toast(`${count} ${count === 1 ? 'student' : 'students'} marked present`);
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    rest.disabled = false;
  }
};

function openThread(student) {
  selectedId = student.id;
  chat.select({ id: student.id, title: student.name, subtitle: `with ${student.parentName}` });
  render();
  chat.open();
}

// ---------------------------------------------------------------- Drawing

function createRow(student) {
  const byId = () => students?.find((s) => s.id === student.id); // the row outlives the data it was made from
  const act = (fn) => () => {
    const now = byId();
    if (now) fn(now);
  };
  return h('li', { class: 'row' },
    h('button', { type: 'button', class: 'person tactile-row', onclick: act(openThread) },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(student.name)),
      h('span', { class: 'names' }, h('strong', {}, student.name), h('small', {}, student.parentName)),
      h('span', { class: 'badge' }), icon('message', 18)),
    h('div', { class: 'segments', role: 'group', 'aria-label': `Attendance of ${student.name}` },
      h('i', { class: 'thumb' }),
      ...STATUSES.map(([status, label]) =>
        h('button', { type: 'button', 'data-status': status, onclick: act((s) => choose(s, status)) }, label))));
}

function updateRow(node, student) {
  const status = statusOf(student) ?? '';
  const segments = $('.segments', node);
  if (segments.dataset.value !== status) segments.dataset.value = status;
  for (const button of segments.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', button.dataset.status === status);
  }
  const person = $('.person', node);
  const badge = $('.badge', node);
  badge.hidden = !student.unread;
  setText(badge, student.unread);
  person.setAttribute('aria-label',
    `Messages about ${student.name}, parent ${student.parentName}${student.unread ? `, ${student.unread} unread` : ''}`);
  node.toggleAttribute('data-selected', student.id === selectedId);
}

function render() {
  syncList($('#classes'), classes, {
    key: (c) => c.id,
    create: (c) => h('button', {
      type: 'button',
      class: 'tab tactile',
      onclick: () => openClass(c.id),
    }, c.name),
    update: (node, c) => node.setAttribute('aria-pressed', c.id === classId),
  });

  setText(dayName, relativeDay(date()));
  dayInput.max = today();
  if (dayInput.value !== date()) dayInput.value = date();
  nextDay.disabled = !pickedDate;

  $('#days').hidden = people.hidden = !classId;
  roster.toggleAttribute('data-stale', !students);
  roster.inert = !students;
  if (!students) return;

  const marked = students.filter(statusOf).length;
  const total = students.length;
  const done = total > 0 && marked === total;
  const ring = $('#ring');
  ring.style.setProperty('--share', total ? marked / total : 0);
  ring.toggleAttribute('data-done', done);
  setText($('span', ring), `${marked}/${total}`);
  const left = total - marked;
  setText($('#headline'), !total ? 'Add your first student' : done ? 'Attendance is complete' : marked ? `${left} ${left === 1 ? 'student' : 'students'} to go` : 'Take attendance');
  renderTally($('#tally'), students.map(statusOf));
  start.hidden = total > 0;
  setText(start, 'Add students');
  rest.hidden = done || total === 0;
  setText(rest, marked ? 'Mark rest present' : 'Mark all present');

  syncList(roster, students, { key: (s) => s.id, create: createRow, update: updateRow });
}

async function load() {
  if (!classes.length) {
    classes = await api.getClasses();
    classId = classes[0]?.id ?? null;
    if (!classId) {
      $('#days').hidden = true;
      roster.replaceChildren();
      setText($('#ring span'), '0/0');
      setText(start, 'New class');
      start.hidden = false;
      setText($('#headline'), 'Create your first class');
      return;
    }
    render();
  }
  const key = rosterKey();
  const reading = selectedId;
  const [answer, markedRead] = await Promise.all([api.getRoster(classId, date()), chat.refresh()]);
  if (markedRead) for (const s of answer) if (s.id === reading) s.unread = 0;
  rosters.set(key, answer);
  if (key !== rosterKey()) return; // the page moved on; another run is waiting
  students = answer;
  setUnread(students.reduce((sum, s) => sum + s.unread, 0));
  render();
}

const refresh = liveRefresh(load);
