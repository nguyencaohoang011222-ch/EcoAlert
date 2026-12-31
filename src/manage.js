// The teacher's dialog for classes, students and parent invitations.
import * as api from './api.js';
import { h } from './ui/dom.js';
import { icon } from './ui/icons.js';

const inviteLink = (code) => new URL(`./#invite=${code}`, location.href).href;

/** Opens the parent's invitation in the teacher's own mail program. */
function mailLink({ email, code }, student) {
  const subject = `${student.name}: attendance alerts on EcoAlert`;
  const body = `Hello ${student.parentName},\n\nPlease join EcoAlert to hear at once when ${student.name} is absent or late, and to reply to me.\n\n`
    + `1. Open ${inviteLink(code)}\n2. Sign up with this email address: ${email}\n\nYour invitation code is ${code}. Please do not share it.`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** `onChange(classId)` runs after every change; classId is set when a class was created. */
export function createManager({ onChange }) {
  const title = h('h2', { id: 'manage-title' });
  const close = h('button', { type: 'button', class: 'icon-button tactile', 'aria-label': 'Close' }, icon('close'));
  const note = h('p', { class: 'note', role: 'status' });
  const content = h('div', { class: 'manage-body' });
  const dialog = h('dialog', { class: 'manage', 'aria-labelledby': 'manage-title' },
    h('div', { class: 'manage-head' }, title, close), note, content);
  document.body.append(dialog);
  close.onclick = () => dialog.close();
  // The backdrop. In braces on purpose: a handler that returns false cancels the click, and with it every submit and link.
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };

  function say(text = '', tone = 'done') {
    note.textContent = text;
    note.dataset.tone = tone;
  }

  function show(name, ...nodes) {
    title.textContent = name;
    say();
    content.replaceChildren(...nodes);
    if (!dialog.open) dialog.showModal();
    content.querySelector('input')?.focus();
  }

  /** Runs one change with its button off, and shows what went wrong. */
  async function attempt(button, work) {
    const label = button.textContent;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Saving…';
    say();
    try {
      await work();
    } catch (error) {
      say(error.message, 'error');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
  }

  /** True when this is the shared demo account, after explaining why it stops here. */
  async function refuseDemo(name) {
    if (!(await api.isDemo())) return false;
    show(name, h('p', { class: 'muted' },
      'The demo account is shared by every visitor, so it cannot hold real families. Sign out and create your own teacher account to add classes, students and parents.'));
    return true;
  }

  async function newClass() {
    if (await refuseDemo('New class')) return;
    const submit = h('button', { type: 'submit', class: 'button primary tactile' }, 'Create class');
    const form = h('form', { class: 'fields' },
      h('label', {}, 'Class name', h('input', { name: 'title', required: true, maxlength: 80, placeholder: 'Grade 5A', autocomplete: 'off' })),
      submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      attempt(submit, async () => {
        const name = form.elements.title.value.trim();
        const id = await api.createClass(name);
        // Show the next step at once; the class list catches up behind it.
        const next = students({ id, name });
        await onChange(id);
        await next;
      });
    };
    show('New class', form);
  }

  function studentRow(student, invite, reload) {
    const actions = h('span', { class: 'actions' });
    if (invite) {
      const copy = h('button', { type: 'button', class: 'button tactile' }, 'Copy link');
      copy.onclick = () => attempt(copy, async () => {
        const link = inviteLink(invite.code);
        await navigator.clipboard.writeText(link).catch(() => { throw new Error(`Copy this link: ${link}`); });
        say(`Link copied. Send it only to ${student.parentName}.`);
      });
      actions.append(h('a', { class: 'button primary tactile', href: mailLink(invite, student) }, 'Email invite'), copy);
    }
    const remove = h('button', { type: 'button', class: 'button danger tactile', 'aria-label': `Remove ${student.name}` }, 'Remove');
    remove.onclick = () => {
      if (!('armed' in remove.dataset)) {
        remove.dataset.armed = '';
        remove.textContent = 'Confirm';
        remove.setAttribute('aria-label', `Confirm: remove ${student.name}`);
        say(`Removing ${student.name} also deletes their attendance and messages.`, 'error');
        return;
      }
      attempt(remove, async () => {
        await api.removeStudent(student.id);
        await reload(`${student.name} was removed.`);
      });
    };
    actions.append(remove);
    const state = invite ? `${invite.email} · not joined yet` : student.parentJoined ? 'joined' : 'no account';
    return h('li', {},
      h('span', { class: 'names' }, h('strong', {}, student.name), h('small', {}, `${student.parentName} · ${state}`)),
      actions);
  }

  async function students(schoolClass) {
    const name = `Students of ${schoolClass.name}`;
    if (await refuseDemo(name)) return;
    const list = h('ul', { class: 'manage-list' });
    const field = (label, props) => h('label', {}, label, h('input', { required: true, maxlength: 80, autocomplete: 'off', ...props }));
    const submit = h('button', { type: 'submit', class: 'button primary tactile' }, 'Add student');
    const form = h('form', { class: 'fields' },
      field('Student name', { name: 'student' }),
      field('Parent name', { name: 'parent' }),
      field('Parent email', { name: 'email', type: 'email', maxlength: 254 }),
      submit);

    async function reload(message) {
      const [people, invites] = await Promise.all([api.getStudents(schoolClass.id), api.getInvites()]);
      list.replaceChildren(...people.map((s) => studentRow(s, invites.get(s.parentId), reload)));
      list.hidden = !people.length;
      if (message) {
        say(message);
        await onChange();
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      attempt(submit, async () => {
        const { student, parent, email } = form.elements;
        const added = student.value.trim();
        await api.addStudent(schoolClass.id, added, parent.value, email.value);
        form.reset();
        await reload(`${added} was added.`);
        student.focus();
      });
    };
    show(name, form, list);
    await reload().catch((error) => say(error.message, 'error'));
  }

  return { newClass, students };
}
