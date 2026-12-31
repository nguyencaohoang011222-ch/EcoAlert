import './styles/index.css';
import * as api from './api.js';
import { DEMO } from './config.js';
import { $ } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { pointerLight } from './ui/pointerLight.js';
import { themeToggle } from './ui/theme.js';

const form = $('#sign-in');
const error = $('#error');
const buttons = document.querySelectorAll('main button');

for (const spot of document.querySelectorAll('[data-icon]')) spot.append(icon(spot.dataset.icon, Number(spot.dataset.size) || 24));
$('.corner').append(themeToggle());
pointerLight();

const enter = (me) => location.replace(`${me.role}.html`);

async function signIn(email, password, button) {
  error.hidden = true;
  for (const b of buttons) b.disabled = true;
  button.dataset.busy = '';
  try {
    enter(await api.signIn(email, password));
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
    for (const b of buttons) b.disabled = false;
    delete button.dataset.busy;
  }
}

if (api.isConfigured) {
  for (const button of document.querySelectorAll('[data-demo]')) {
    const account = DEMO[button.dataset.demo];
    button.onclick = () => signIn(account.email, account.password, button);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    signIn(form.email.value.trim(), form.password.value, $('button', form));
  };
  // Already signed in on this tab. If that check fails, signing in again will say why.
  api.getMe().then((me) => me && enter(me)).catch(() => {});
} else {
  for (const b of buttons) b.disabled = true;
  error.textContent = 'Supabase is not connected yet. Follow the setup steps in README.md, then fill in src/config.js.';
  error.hidden = false;
}
