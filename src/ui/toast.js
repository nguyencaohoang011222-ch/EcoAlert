import { h } from './dom.js';
import { icon } from './icons.js';

const stack = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
document.body.append(stack);

/** A short answer to something the person just did. `tone` is 'done', 'late', 'absent' or 'error'. */
export function toast(text, tone = 'done') {
  // The same news twice replaces itself instead of piling up.
  for (const old of stack.children) if (old.dataset.text === text) old.remove();
  while (stack.children.length >= 3) stack.firstElementChild.remove();

  const glyph = { done: 'check', late: 'clock', absent: 'message', error: 'close' }[tone];
  const node = h('div', { class: 'toast', 'data-tone': tone, 'data-text': text }, icon(glyph, 18), h('span', {}, text));
  stack.append(node);
  setTimeout(() => {
    node.dataset.leaving = '';
    setTimeout(() => node.remove(), 200);
  }, tone === 'error' ? 7000 : 4000);
}
