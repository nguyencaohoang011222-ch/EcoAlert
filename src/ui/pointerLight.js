/** How far the light reaches: the radius of the .card::before gradient in base.css. */
const REACH = 260;

/** Lights the 1px edge of every card near the mouse. One tracker, so the light runs on across the gaps. */
export function pointerLight() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const root = document.documentElement;
  let x = 0;
  let y = 0;
  let frame = 0;

  const paint = () => {
    frame = 0;
    // Read every box before writing any style, so the browser lays out only once.
    const boxes = [...document.querySelectorAll('.card')].map((el) => [el, el.getBoundingClientRect()]);
    for (const [el, r] of boxes) {
      const distance = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (distance > REACH) continue;
      el.style.setProperty('--pointer-x', `${x - r.left}px`);
      el.style.setProperty('--pointer-y', `${y - r.top}px`);
    }
  };
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    x = e.clientX;
    y = e.clientY;
    root.dataset.pointerLight = '';
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  root.addEventListener('pointerleave', () => delete root.dataset.pointerLight);
}
