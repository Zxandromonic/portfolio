// A pointer for the page that something other than a mouse can move. The hand tracker uses it.
const dot = document.createElement('div'); dot.id = 'hand-pointer'; dot.setAttribute('aria-hidden', 'true'); dot.hidden = true;
let x = 0, y = 0, over = null, held = null, lit = null;
const USABLE = 'button,a[href],input,summary,textarea,select,label';

const send = (el, type, bubbles = true) => el && el.dispatchEvent(new PointerEvent(type, { bubbles, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 99, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: held ? 1 : 0 }));
const usable = el => { const u = el && el.closest(USABLE); return u && !u.disabled ? u : null; };
const light = el => { if (lit === el) return; lit?.classList.remove('hand-on'); lit = el; lit?.classList.add('hand-on'); };

// Sliders don't react to made-up drags, so set their value from where the pointer is.
function slide(el) {
  const b = el.getBoundingClientRect(), lo = +el.min || 0, hi = el.max === '' ? 100 : +el.max;
  el.value = lo + (hi - lo) * Math.min(1, Math.max(0, (x - b.left - 8) / (b.width - 16)));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export const pointer = {
  show() { if (!dot.isConnected) document.body.append(dot); dot.hidden = false; },
  hide() { this.up(true); if (over) this.leave(null); light(null); dot.hidden = true; },
  leave(next) { for (let e = over; e && !e.contains(next); e = e.parentElement) send(e, 'pointerleave', false); over = next; },
  get at() { return [x, y]; },
  get moved() { return !!held && held.far; },
  move(nx, ny) {
    x = nx; y = ny; dot.style.transform = `translate(${x}px,${y}px)`;
    const el = document.elementFromPoint(x, y); if (el !== over) this.leave(el);
    if (held) { if (Math.hypot(x - held.x, y - held.y) > 14) held.far = true; if (held.range) slide(held.range); else send(held.el, 'pointermove'); }
    else { light(usable(el)); send(el, 'pointermove'); }
  },
  down() {
    if (held) return; const el = document.elementFromPoint(x, y); if (!el) return;
    const u = usable(el); held = { el, u, x, y, far: false, range: u && u.type === 'range' && !u.disabled ? u : null }; dot.classList.add('down');
    if (held.range) slide(held.range); else send(el, 'pointerdown');
  },
  // Letting go clicks, unless the pointer was dragged or the hand was lost.
  up(cancel) {
    if (!held) return; const h = held; held = null; dot.classList.remove('down');
    if (h.range) { h.range.dispatchEvent(new Event('change', { bubbles: true })); return; }
    send(h.el, cancel ? 'pointercancel' : 'pointerup');
    if (!cancel && !h.far) { const t = h.u || h.el; if (t.matches('textarea,input')) t.focus(); (t.click ? t : t.parentElement).click(); }
  },
  scroll(dy) { scrollBy({ top: dy, behavior: 'instant' }); },
};
