import { $, h, setText, syncList } from './dom.js';

const LABEL = { present: 'present', late: 'late', absent: 'absent' };

/** "4 present · 1 late · 0 absent", each with its colour. */
export function renderTally(container, statuses) {
  const list = Object.values(statuses);
  syncList(container, Object.keys(LABEL), {
    key: (status) => status,
    create: (status) => h('span', { 'data-status': status }, h('b', {}), ` ${LABEL[status]}`),
    update: (node, status) => setText($('b', node), list.filter((s) => s === status).length),
  });
}
