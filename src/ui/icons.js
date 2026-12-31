// One icon set: 24 grid, round caps, 1.6 stroke. Constant strings only, never user input.
const GLYPHS = {
  // A bell whose clapper is the live dot.
  logo: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5"/><path d="M4 16.5h16"/><circle cx="12" cy="20" r="1.9" fill="currentColor" stroke="none"/><path d="M12 5V3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><g class="ic-rays"><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5"/></g>',
  moon: '<path d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z"/><circle cx="17.8" cy="6.2" r="1.6" fill="currentColor" stroke="none"/>',
  message: '<path d="M7.5 4h9A3.5 3.5 0 0 1 20 7.5v5a3.5 3.5 0 0 1-3.5 3.5H12l-4.5 4v-4A3.5 3.5 0 0 1 4 12.5v-5A3.5 3.5 0 0 1 7.5 4z"/><path d="M8.5 10h7"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  check: '<path d="m5.5 12.5 4.2 4.2 8.8-9.4"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.5V12l3 2"/>',
  absent: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 9-6.7"/><path d="m16 16 4.5 4.5M20.5 16 16 20.5"/>',
  waiting: '<circle cx="12" cy="12" r="8.4" stroke-dasharray="3 3.6"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  people: '<circle cx="9.5" cy="8" r="3.6"/><path d="M3 19.5a6.5 6.5 0 0 1 13 0"/><path d="M16 4.8a3.6 3.6 0 0 1 0 6.4M18.5 14.2a6.5 6.5 0 0 1 2.7 5.3"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  send: '<path d="M12 19V5.5M6 11.5l6-6 6 6"/>',
  exit: '<path d="M10 4H7.5A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20H10"/><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>',
};

export function icon(name, size = 20) {
  const box = document.createElement('span');
  box.className = 'icon';
  box.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[name]}</svg>`;
  return box;
}
