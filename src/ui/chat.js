import * as api from '../api.js';
import { clock, relativeDay, toKey } from './dates.js';
import { $, fadeEnds, h, setText, syncList } from './dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';

const AUTHOR = { system: 'Automatic alert', teacher: 'Teacher', parent: 'Parent' };
const narrow = matchMedia('(max-width: 899px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * The conversation card: a column on a wide screen, a bottom sheet on a phone.
 * `viewer` is 'teacher' or 'parent'; `onChange` runs after a message was sent or the sheet opened.
 */
export function createChat({ viewer, quickReplies = [], onChange }) {
  const root = $('#chat');
  const behind = [$('header'), $('#main-column')];
  const drafts = new Map(); // text not sent yet, per student
  const threads = new Map(); // the last known messages, per student, so going back to one is instant
  let outbox = []; // on its way to the database: { key, studentId, sender, body, created_at }
  let sent = 0;
  let student = null;
  let shown = null; // the student whose messages are on screen
  let opener = null;

  const title = h('h2', { id: 'chat-title' });
  const subtitle = h('p', { class: 'muted' });
  const close = h('button', { type: 'button', class: 'icon-button tactile sheet-only', 'aria-label': 'Close messages', onclick: () => closeSheet() }, icon('close'));
  const list = h('ol', { class: 'thread fade-ends', tabindex: '0', 'aria-label': 'Messages' });
  const empty = h('div', { class: 'empty' }, icon('message', 28), h('p', {}));
  const quick = h('div', { class: 'quick' }, ...quickReplies.map((text) =>
    h('button', { type: 'button', class: 'button tactile', onclick: () => send(text) }, text)));
  const input = h('textarea', { rows: '1', maxlength: '500', 'aria-label': 'Message', placeholder: 'Write a message' });
  const submit = h('button', { type: 'submit', class: 'send tactile', 'aria-label': 'Send', disabled: true }, icon('send'));
  const form = h('form', {}, input, submit);
  root.append(h('div', { class: 'chat-head' }, h('div', {}, title, subtitle), close), list, empty, quick, form);
  root.setAttribute('aria-labelledby', 'chat-title');
  fadeEnds(list);

  // Someone reading the newest message keeps seeing it when the card changes size (rotation, keyboard, sheet).
  let pinned = true;
  const isAtEnd = () => list.scrollTop + list.clientHeight > list.scrollHeight - 80;
  list.addEventListener('scroll', () => (pinned = isAtEnd()), { passive: true });
  new ResizeObserver(() => {
    if (pinned) list.scrollTop = list.scrollHeight;
  }).observe(list);

  const fitInput = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight + 2, 120)}px`;
    // Until the conversation is here, a new message could not be told apart from an old one.
    const ready = threads.has(student?.id);
    submit.disabled = !ready || !input.value.trim();
    for (const button of quick.children) button.disabled = !ready;
  };
  input.oninput = () => {
    if (student) drafts.set(student.id, input.value);
    fitInput();
  };
  input.onkeydown = (e) => {
    // isComposing: Enter is also how a Vietnamese or Chinese keyboard accepts a word.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    form.requestSubmit();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    send(input.value);
  };

  let line = Promise.resolve(); // messages leave one after another, in the order they were written
  /** Shows the message at once and sends it behind the scenes. If that fails, the text goes back into the field. */
  function send(text) {
    const body = text.trim();
    if (!body || !threads.has(student?.id)) return;
    const { id } = student;
    const item = { key: `new-${++sent}`, studentId: id, sender: viewer, body, created_at: new Date().toISOString() };
    outbox.push(item);
    // Only what was sent is cleared: a quick reply leaves a half-written message alone.
    if (drafts.get(id) === text) setDraft(id, '');
    render();

    line = line.then(() => api.sendMessage(id, body)).then(onChange, (error) => {
      if (!outbox.includes(item)) return; // it did arrive, only the answer got lost
      outbox = outbox.filter((x) => x !== item);
      setDraft(id, [body, drafts.get(id)].filter(Boolean).join('\n'));
      toast(`Not sent. ${error.message}`, 'error');
      if (student?.id === id) render();
    });
  }
  function setDraft(id, text) {
    drafts.set(id, text);
    if (student?.id !== id) return;
    input.value = text;
    fitInput();
  }

  /** On a phone the sheet covers the page, so what is behind it must not take focus. */
  function applySheet() {
    const open = root.hasAttribute('data-open');
    const covers = open && narrow.matches;
    for (const el of behind) el.inert = covers;
    document.documentElement.toggleAttribute('data-sheet', covers);
  }
  function openSheet() {
    opener = document.activeElement;
    root.setAttribute('data-open', '');
    applySheet();
    if (narrow.matches) {
      list.scrollTop = list.scrollHeight;
      close.focus({ preventScroll: true });
    }
  }
  function closeSheet() {
    root.removeAttribute('data-open');
    applySheet();
    opener?.focus?.({ preventScroll: true });
    opener = null;
  }
  narrow.addEventListener('change', applySheet);
  $('#backdrop').onclick = closeSheet;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && narrow.matches && root.hasAttribute('data-open')) closeSheet();
  });

  /** Chooses the conversation. `next` is { id, title, subtitle }, or null for none. */
  function select(next) {
    if (next?.id !== student?.id) {
      input.value = next ? drafts.get(next.id) ?? '' : '';
      list.replaceChildren();
      shown = null;
    }
    student = next;
    setText(title, next?.title ?? 'Messages');
    setText(subtitle, next?.subtitle ?? '');
    form.hidden = quick.hidden = !next;
    quick.hidden ||= !quickReplies.length;
    list.hidden = !next;
    empty.hidden = Boolean(next);
    setText($('p', empty), 'Choose a student to read and write messages.');
    fitInput();
    if (next && threads.has(next.id)) render();
  }

  const isVisible = () => !document.hidden && (!narrow.matches || root.hasAttribute('data-open'));

  /**
   * Loads the chosen conversation and, if someone is really looking at it, marks it read.
   * Resolves to true when that changed something.
   */
  async function refresh() {
    if (!student) return false;
    const { id } = student;
    const messages = await api.getMessages(id);
    claimSent(id, messages);
    threads.set(id, messages);
    if (student?.id !== id) return false; // another conversation was opened meanwhile
    if (shown !== id) fitInput(); // the first load unlocks sending
    render();
    const theirs = (m) => (m.sender === 'parent') === (viewer === 'teacher');
    if (!isVisible() || !messages.some((m) => theirs(m) && !m.read_at)) return false;
    await api.markRead(id);
    return true;
  }

  /** A message shown early keeps its bubble when the real one arrives, instead of appearing twice. */
  function claimSent(id, messages) {
    const known = new Set(threads.get(id)?.map((m) => m.id));
    for (const message of messages) {
      if (known.has(message.id)) continue;
      const item = outbox.find((x) => x.studentId === id && x.sender === message.sender && x.body === message.body);
      if (!item) continue;
      outbox = outbox.filter((x) => x !== item);
      const bubble = student?.id === id && $(`[data-key="${item.key}"]`, list);
      if (bubble) bubble.dataset.key = message.id;
    }
  }

  function render() {
    const messages = [...(threads.get(student.id) ?? []), ...outbox.filter((x) => x.studentId === student.id)];
    const first = shown !== student.id;
    const atEnd = isAtEnd();
    const last = list.lastElementChild?.dataset.key;

    const rows = [];
    let day = '';
    for (const message of messages) {
      const key = toKey(new Date(message.created_at));
      if (key !== day) rows.push({ day: (day = key) });
      rows.push(message);
    }
    syncList(list, rows, {
      key: (row) => row.id ?? row.key ?? row.day,
      create: (row) => {
        if (row.day) return h('li', { class: 'day' });
        const mine = (row.sender === 'parent') === (viewer === 'parent');
        // Only news arriving in an open conversation moves; opening one is still.
        return h('li', { class: `bubble ${mine ? 'mine' : ''} ${first ? '' : 'arrives'}`, 'data-sender': row.sender },
          row.sender === 'system' && h('small', { class: 'author' }, AUTHOR.system),
          h('p', {}, row.body),
          h('small', { class: 'meta' }));
      },
      update: (node, row) => {
        if (row.day) return setText(node, relativeDay(row.day)); // "Today" becomes "Yesterday" at midnight
        const receipt = row.key ? ' · Sending' : row.read_at ? ' · Read' : ' · Sent';
        setText($('.meta', node), clock(new Date(row.created_at)) + (node.classList.contains('mine') ? receipt : ''));
      },
    });
    empty.hidden = messages.length > 0;
    list.hidden = messages.length === 0;
    setText($('p', empty), 'No messages yet. Alerts and replies will appear here.');
    shown = student.id;

    if (first) list.scrollTop = list.scrollHeight;
    else if (list.lastElementChild?.dataset.key !== last && (atEnd || list.lastElementChild.classList.contains('mine'))) {
      list.scrollTo({ top: list.scrollHeight, behavior: calm.matches ? 'auto' : 'smooth' });
    }
  }

  select(null);
  return {
    select,
    refresh,
    open: () => {
      openSheet();
      onChange();
    },
    focusInput: () => input.focus(),
    /** Who wrote last in the open conversation: 'system', 'teacher', 'parent' or null. */
    lastSender: () => outbox.findLast((x) => x.studentId === student?.id)?.sender ?? threads.get(student?.id)?.at(-1)?.sender ?? null,
  };
}
