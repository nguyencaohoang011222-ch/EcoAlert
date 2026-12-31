import './styles/index.css';
import * as api from './api.js';
import { createChat } from './ui/chat.js';
import { fromKey, longDay, monthName, toKey, today } from './ui/dates.js';
import { $, firstName, h, setText, syncList } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { liveRefresh, openShell, setUnread } from './ui/shell.js';
import { renderTally } from './ui/tally.js';

await openShell('parent');

let children = [];
let childId = null;
let monthsBack = 0;
const histories = new Map(); // attendance per child and month, so going back to one is instant

const chat = createChat({
  viewer: 'parent',
  quickReplies: ['My child is sick today.', 'We have a medical appointment.', 'We are on our way.'],
  onChange: () => refresh(),
});
const child = () => children.find((c) => c.id === childId);

// ---------------------------------------------------------------- Today

/** What the top card says for each status. */
const TODAY = {
  present: { icon: 'check', title: (name) => `${name} is at school`, text: (teacher) => `Marked present by ${teacher} today.` },
  late: { icon: 'clock', title: (name) => `${name} arrived late today`, text: (teacher) => `Marked late by ${teacher}.` },
  absent: { icon: 'absent', title: (name) => `${name} was marked absent today`, text: (teacher) => `Tell ${teacher} why, or that something is wrong.` },
  none: { icon: 'waiting', title: (name) => `${name} is not marked yet today`, text: () => 'You will hear at once about an absence or a late arrival.' },
};

const reply = $('#reply');
reply.onclick = () => {
  chat.open();
  if (matchMedia('(min-width: 900px)').matches) chat.focusInput();
};

function renderToday({ name, teacherName, status, unread }) {
  const card = $('#today');
  const state = status ?? 'none';
  const answered = status === 'absent' && chat.lastSender() === 'parent';
  if (card.dataset.status !== state) {
    card.dataset.status = state;
    $('.today-icon', card).replaceChildren(icon(TODAY[state].icon, 28));
  }
  setText($('h1', card), TODAY[state].title(firstName(name)));
  setText($('p', card), answered ? `${teacherName} has your reply.` : TODAY[state].text(teacherName));
  reply.hidden = false;
  reply.classList.toggle('primary', (status === 'absent' && !answered) || unread > 0);
  setText(reply, unread ? `Read ${unread} new` : status === 'absent' && !answered ? 'Reply to the school' : 'Messages');
}

// ---------------------------------------------------------------- Month

const earlier = h('button', { type: 'button', class: 'icon-button tactile', 'aria-label': 'Previous month' }, icon('left'));
const later = h('button', { type: 'button', class: 'icon-button tactile', 'aria-label': 'Next month' }, icon('right'));
$('#months').append(earlier, later);
earlier.onclick = () => turn(1);
later.onclick = () => turn(-1);

function turn(step) {
  monthsBack = Math.max(0, monthsBack + step);
  renderMonth();
  refresh();
}

/** Every day of the shown month. */
function monthDays() {
  const now = fromKey(today());
  const day = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1, 12);
  const month = day.getMonth();
  const days = [];
  for (; day.getMonth() === month; day.setDate(day.getDate() + 1)) days.push(toKey(day));
  return days;
}
const historyKey = (days) => `${childId} ${days[0]}`;

function renderMonth() {
  const days = monthDays();
  const known = histories.get(historyKey(days)) ?? new Map();
  setText($('#month-name'), monthName(fromKey(days[0])));
  later.disabled = monthsBack === 0;
  syncList($('#days'), days, {
    key: (day) => day,
    create: (day) => {
      const node = h('li', {}, h('span', {}, String(Number(day.slice(8)))));
      if (day.endsWith('-01')) node.style.gridColumnStart = (fromKey(day).getDay() + 6) % 7 + 1; // weeks start on Monday
      return node;
    },
    update: (node, day) => {
      const status = known.get(day) ?? '';
      if (node.dataset.status !== status) node.dataset.status = status;
      node.toggleAttribute('data-today', day === today());
      const label = `${longDay(fromKey(day))}: ${status || 'no record'}`;
      node.title = label;
      node.setAttribute('aria-label', label);
    },
  });
  renderTally($('#tally'), [...known.values()]);
}

// ---------------------------------------------------------------- Page

function selectChild(next) {
  childId = next.id;
  chat.select({ id: next.id, title: 'Messages', subtitle: `${next.teacherName}, about ${firstName(next.name)}` });
}

function render() {
  const container = $('#children');
  container.hidden = children.length < 2;
  syncList(container, children, {
    key: (c) => c.id,
    create: (c) => h('button', {
      type: 'button',
      class: 'tab tactile',
      onclick: () => {
        if (c.id === childId) return;
        selectChild(children.find((x) => x.id === c.id));
        render();
        refresh();
      },
    }, firstName(c.name), h('small', {}, c.className), h('span', { class: 'badge' })),
    update: (node, c) => {
      node.setAttribute('aria-pressed', c.id === childId);
      const badge = $('.badge', node);
      badge.hidden = !c.unread || c.id === childId;
      setText(badge, c.unread);
    },
  });
  if (child()) renderToday(child());
  renderMonth();
  setUnread(children.reduce((sum, c) => sum + c.unread, 0));
}

async function load() {
  children = await api.getChildren(today());
  if (!children.length) {
    setText($('#today h1'), 'No child is linked to your account yet');
    setText($('#today p'), 'Please contact the school.');
    return;
  }
  // Start with the child that has news.
  if (!child()) selectChild(children.find((c) => c.unread) ?? children[0]);
  render();

  const days = monthDays();
  const key = historyKey(days);
  const reading = child();
  const [history, markedRead] = await Promise.all([
    api.getHistory(childId, days[0], days.at(-1)),
    chat.refresh(),
  ]);
  histories.set(key, history);
  if (markedRead) reading.unread = 0;
  render();
}

const refresh = liveRefresh(load);
