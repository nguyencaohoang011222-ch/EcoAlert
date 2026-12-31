import { h } from './dom.js';
import { icon } from './icons.js';

/** One click between day and night. The first theme is set in each page's <head>, before anything is painted. */
export function themeToggle() {
  const root = document.documentElement;
  const button = h('button', { type: 'button', class: 'icon-button tactile theme-toggle' }, icon('sun'), icon('moon'));
  const name = () => {
    const label = root.dataset.theme === 'light' ? 'Switch to dark' : 'Switch to light';
    button.title = label;
    button.setAttribute('aria-label', label);
  };
  button.onclick = () => {
    const theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    const change = () => {
      root.dataset.theme = theme;
      name();
    };
    try {
      localStorage.setItem('ecoalert.theme', theme);
    } catch {} // private mode: the choice lasts until the page closes
    // The whole page fades across instead of every colour changing on its own.
    if (document.startViewTransition) document.startViewTransition(change);
    else change();
  };
  name();
  return button;
}
