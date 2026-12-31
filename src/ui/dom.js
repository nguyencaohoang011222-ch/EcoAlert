export const $ = (selector, root = document) => root.querySelector(selector);

/**
 * Creates an element: h('button', { class: 'x', onclick: fn }, 'text', child).
 * Text always goes in as text nodes, so nothing people type is ever parsed as HTML.
 */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** Sets text only when it changed, so a refresh never disturbs a selection or a screen reader. */
export function setText(node, text) {
  if (node.textContent !== String(text)) node.textContent = text;
}

/**
 * Makes the children of `container` match `items`, reusing the element of each key.
 * Elements that stay are updated in place: they keep focus, scroll and running transitions.
 */
export function syncList(container, items, { key, create, update }) {
  for (const node of [...container.children]) if (!node.dataset.key) node.remove(); // loading placeholders
  const old = new Map([...container.children].map((node) => [node.dataset.key, node]));
  // What is gone leaves first, so nothing that stays has to be moved around it.
  const wanted = new Set(items.map((item) => String(key(item))));
  for (const [id, node] of old) if (!wanted.has(id)) node.remove();
  items.forEach((item, i) => {
    const id = String(key(item));
    let node = old.get(id);
    if (!node) {
      node = create(item);
      node.dataset.key = id;
    }
    update?.(node, item);
    if (container.children[i] !== node) container.insertBefore(node, container.children[i] ?? null);
  });
}

/** Marks a scroller with data-before / data-after while there is more to see; CSS fades that edge. */
export function fadeEnds(el) {
  const check = () => {
    el.toggleAttribute('data-before', el.scrollTop > 4);
    el.toggleAttribute('data-after', el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  };
  el.addEventListener('scroll', check, { passive: true });
  new ResizeObserver(check).observe(el);
  new MutationObserver(check).observe(el, { childList: true, subtree: true });
  check();
}

export const initials = (name) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
export const firstName = (name) => name.split(/\s+/)[0];
