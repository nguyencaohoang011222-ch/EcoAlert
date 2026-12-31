import * as api from '../api.js';
import { $, h, setText } from './dom.js';
import { icon } from './icons.js';
import { pointerLight } from './pointerLight.js';
import { themeToggle } from './theme.js';
import { toast } from './toast.js';

/** Fills the header and returns the signed-in person, or leaves for the right page and never resolves. */
export async function openShell(role) {
  let me;
  try {
    me = await api.getMe();
  } catch (error) {
    // Offline or a paused project: stay here and say so, a sign-in page would not help.
    toast(error.message, 'error');
    $('main').replaceChildren(h('div', { class: 'card stopped' },
      h('h1', {}, 'EcoAlert cannot reach the school'),
      h('p', {}, 'Check the connection, then try again.'),
      h('button', { type: 'button', class: 'button primary tactile', onclick: () => location.reload() }, 'Try again')));
    return new Promise(() => {});
  }
  if (me?.role !== role) {
    location.replace(me ? `${me.role}.html` : './');
    return new Promise(() => {});
  }

  api.onSignedOut(() => location.replace('./'));
  const leave = h('button', { type: 'button', class: 'icon-button tactile', title: 'Sign out', 'aria-label': 'Sign out' }, icon('exit'));
  leave.onclick = async () => {
    leave.disabled = true;
    await api.signOut();
    location.replace('./');
  };
  $('header').append(
    h('span', { class: 'brand' }, icon('logo', 24), 'EcoAlert'),
    h('span', { class: 'live', id: 'live', role: 'status' }, h('i', { class: 'beacon' }), h('span', {}, 'Connecting')),
    h('span', { class: 'who' }, h('strong', {}, me.full_name), h('small', {}, role === 'teacher' ? 'Teacher' : 'Parent')),
    themeToggle(),
    leave,
  );
  pointerLight();
  return me;
}

const pageTitle = document.title;

/** Shows unread messages in the tab's name, for when another tab is in front. */
export function setUnread(count) {
  document.title = count ? `(${count}) ${pageTitle}` : pageTitle;
}

/**
 * Runs `refresh` now, after every change in the database, and whenever the page may have missed one.
 * Returns the function that asks for another run; it resolves once fresh data is on screen.
 */
export function liveRefresh(refresh) {
  let current = null;
  let again = false;

  async function loop() {
    do {
      again = false;
      try {
        await refresh();
      } catch (error) {
        toast(error.message, 'error');
      }
    } while (again);
    current = null;
  }
  // Never two at once: an older answer could overwrite a newer one.
  const run = () => {
    if (current) again = true;
    else current = loop();
    return current;
  };

  const live = $('#live');
  let connected = false;
  const show = (on) => {
    live.dataset.on = on;
    setText($('span', live), on ? 'Live' : 'Reconnecting');
  };
  api.subscribe(run, (on) => {
    connected = on;
    show(on);
    if (on) run(); // catches up on whatever happened while the line was down
  }).catch(() => show(false));

  addEventListener('online', () => {
    show(connected); // a short drop may not have closed the channel
    run();
  });
  addEventListener('offline', () => show(false));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) run();
  });
  run();
  return run;
}
