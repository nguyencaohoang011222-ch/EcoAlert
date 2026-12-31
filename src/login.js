import './styles/index.css';
import * as api from './api.js';
import { DEMO } from './config.js';
import { $, setText } from './ui/dom.js';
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

// ---------------------------------------------------------------- Own account

const MODES = {
  signin: { submit: 'Sign in', hint: '' },
  teacher: { submit: 'Create teacher account', hint: 'Create your classes, then invite the parents.' },
  parent: { submit: 'Join', hint: 'Use the email address your teacher invited. If you already have an account, use its password.' },
};
let mode;

function setMode(next) {
  mode = next;
  for (const tab of document.querySelectorAll('[data-mode]')) tab.setAttribute('aria-pressed', tab.dataset.mode === mode);
  for (const label of document.querySelectorAll('[data-for]')) {
    label.hidden = label.dataset.for !== mode;
    $('input', label).disabled = label.hidden; // a hidden required field would block the form
  }
  setText($('#submit'), MODES[mode].submit);
  setText($('#mode-hint'), MODES[mode].hint);
  $('#mode-hint').hidden = !MODES[mode].hint;
  form.password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  form.password.minLength = mode === 'signin' ? 0 : 8;
  error.hidden = true;
}
for (const tab of document.querySelectorAll('[data-mode]')) tab.onclick = () => setMode(tab.dataset.mode);
setMode('signin');

/** An invitation link ends in #invite=CODE. The part after # is never sent to a server. */
function readInvite() {
  const code = new URLSearchParams(location.hash.slice(1)).get('invite');
  if (!code) return false;
  $('details').open = true;
  setMode('parent');
  form.code.value = code;
  return true;
}
addEventListener('hashchange', readInvite);
const invited = readInvite();

function submitOwn() {
  const email = form.email.value.trim();
  const password = form.password.value;
  if (mode === 'teacher') return api.joinAsTeacher(email, password, form.fullname.value);
  if (mode === 'parent') return api.joinAsParent(email, password, form.code.value);
  return api.signIn(email, password);
}

// ---------------------------------------------------------------- Entering

async function attempt(work, button) {
  error.hidden = true;
  for (const b of buttons) b.disabled = true;
  button.dataset.busy = '';
  try {
    enter(await work());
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
    button.onclick = () => attempt(() => api.signIn(account.email, account.password), button);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    attempt(submitOwn, $('#submit'));
  };
  // Already signed in on this tab. If that check fails, signing in again will say why.
  // An invitation comes first: it may be for someone else than the person signed in here.
  if (!invited) api.getMe().then((me) => me && enter(me)).catch(() => {});
} else {
  for (const b of buttons) b.disabled = true;
  error.textContent = 'Supabase is not connected yet. Follow the setup steps in README.md, then fill in src/config.js.';
  error.hidden = false;
}
