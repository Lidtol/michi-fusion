// Ayudantes para crear elementos sin innerHTML. El texto siempre entra como
// nodo de texto, así un nombre de usuario como "<img onerror=…>" se ve tal cual
// y no se ejecuta (evita XSS).

/**
 * h('button', { class: 'btn', onClick: fn, disabled: true }, 'Texto', otroNodo)
 * - on…: añade un listener (onClick → click).
 * - class: className.
 * - true: atributo vacío; false, null o undefined: no se pone.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Igual que h pero para SVG (necesita createElementNS). */
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  el.append(...children);
  return el;
}

/** Hace que un elemento repita una animación CSS aunque ya la tuviera. */
export function replayClass(el, name) {
  el.classList.remove(name);
  void el.offsetWidth; // fuerza al navegador a recalcular para reiniciar la animación
  el.classList.add(name);
}

/** Mensaje flotante que desaparece solo. */
export function toast(text, kind = 'info') {
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}
