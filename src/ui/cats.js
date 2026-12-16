import { s } from './dom.js';
import { expOf, ownerOf, valueOf, NEUTRAL, PLAYER_A } from '../game/cell.js';

// Dibujos propios en SVG: cada ficha es un gato que crece y gana accesorios al
// subir de nivel. Las neutrales son un pescadito (2) o un ovillo de lana (4).

export const CAT_NAMES = [
  '',
  'Gatito',
  'Gato joven',
  'Gato',
  'Gato gordito',
  'Gato grandullón',
  'Gato ninja',
  'Gato sabio',
  'Gato rey',
  'Gato emperador',
  'Gato legendario',
  'Gato legendario',
];

const NEUTRAL_NAMES = { 1: 'Pescadito', 2: 'Ovillo de lana' };

const PALETTE = {
  [PLAYER_A]: { fur: '#f4a259', stripe: '#d9822b', inner: '#ffd6b0', eye: '#3a2a1a', nose: '#e0607e' },
  2: { fur: '#33313b', stripe: '#1e1d24', inner: '#6b6475', eye: '#ffd43b', nose: '#c86b85' },
};

/** Nombre legible de una ficha, para el title y los lectores de pantalla. */
export function tileName(byte) {
  const exp = expOf(byte);
  const name = ownerOf(byte) === NEUTRAL ? (NEUTRAL_NAMES[exp] ?? 'Premio') : CAT_NAMES[exp];
  return `${name} (${valueOf(byte)})`;
}

function fish() {
  return s('svg', { viewBox: '0 0 100 100', class: 'art' },
    s('ellipse', { cx: 45, cy: 52, rx: 30, ry: 17, fill: '#6ec1e4' }),
    s('polygon', { points: '70,52 92,34 92,70', fill: '#4aa3c9' }),
    s('path', { d: 'M40 40 q8 12 0 24', stroke: '#4aa3c9', 'stroke-width': 3, fill: 'none' }),
    s('circle', { cx: 28, cy: 48, r: 4, fill: '#1d3557' }),
  );
}

function yarn() {
  return s('svg', { viewBox: '0 0 100 100', class: 'art' },
    s('circle', { cx: 50, cy: 52, r: 32, fill: '#e56b9f' }),
    s('path', { d: 'M24 40 q26 -14 52 6', stroke: '#c04a7e', 'stroke-width': 4, fill: 'none' }),
    s('path', { d: 'M22 58 q30 -16 56 4', stroke: '#c04a7e', 'stroke-width': 4, fill: 'none' }),
    s('path', { d: 'M34 80 q12 -30 40 -46', stroke: '#c04a7e', 'stroke-width': 4, fill: 'none' }),
    s('path', { d: 'M80 64 q10 10 4 22', stroke: '#e56b9f', 'stroke-width': 4, fill: 'none' }),
  );
}

/** Cara de gato. El nivel cambia la anchura y añade accesorios. */
function cat(owner, exp) {
  const c = PALETTE[owner];
  const rx = exp >= 4 ? 40 : 36; // a partir de «gordito» la cara es más ancha
  const parts = [
    s('polygon', { points: '16,46 26,8 48,32', fill: c.fur }),
    s('polygon', { points: '84,46 74,8 52,32', fill: c.fur }),
    s('polygon', { points: '23,38 28,18 40,32', fill: c.inner }),
    s('polygon', { points: '77,38 72,18 60,32', fill: c.inner }),
    s('ellipse', { cx: 50, cy: 60, rx, ry: 32, fill: c.fur }),
    s('path', { d: 'M44 30 l2 10 M50 28 v12 M56 30 l-2 10', stroke: c.stripe, 'stroke-width': 3, 'stroke-linecap': 'round' }),
    s('ellipse', { cx: 37, cy: 58, rx: 5, ry: 6, fill: c.eye }),
    s('ellipse', { cx: 63, cy: 58, rx: 5, ry: 6, fill: c.eye }),
    s('polygon', { points: '46,68 54,68 50,73', fill: c.nose }),
    s('path', { d: 'M50 73 q-5 6 -10 2 M50 73 q5 6 10 2', stroke: c.stripe, 'stroke-width': 2, fill: 'none' }),
    s('path', { d: 'M30 70 h-16 M30 74 l-14 4 M70 70 h16 M70 74 l14 4', stroke: c.inner, 'stroke-width': 1.5 }),
  ];
  if (exp === 6) {
    // Ninja: cinta roja en la frente.
    parts.push(s('rect', { x: 14, y: 42, width: 72, height: 8, rx: 3, fill: '#d62828' }));
    parts.push(s('path', { d: 'M86 46 l10 -6 M86 46 l10 4', stroke: '#d62828', 'stroke-width': 4 }));
  }
  if (exp === 7) {
    // Sabio: gafas redondas.
    parts.push(s('circle', { cx: 37, cy: 58, r: 10, fill: 'none', stroke: '#8d6e63', 'stroke-width': 3 }));
    parts.push(s('circle', { cx: 63, cy: 58, r: 10, fill: 'none', stroke: '#8d6e63', 'stroke-width': 3 }));
    parts.push(s('path', { d: 'M47 58 h6', stroke: '#8d6e63', 'stroke-width': 3 }));
  }
  if (exp >= 8) {
    // Rey y emperador: corona; el emperador lleva una gema.
    parts.push(s('polygon', { points: '30,30 34,10 42,22 50,6 58,22 66,10 70,30', fill: '#ffc93c', stroke: '#e0a800', 'stroke-width': 2 }));
    if (exp >= 9) parts.push(s('circle', { cx: 50, cy: 22, r: 4, fill: '#7b2cbf' }));
  }
  if (exp >= 10) {
    // Legendario: brillo dorado alrededor.
    parts.unshift(s('circle', { cx: 50, cy: 54, r: 48, fill: 'none', stroke: '#ffd43b', 'stroke-width': 4, 'stroke-dasharray': '6 6' }));
  }
  return s('svg', { viewBox: '0 0 100 100', class: 'art' }, ...parts);
}

/** Dibujo de la ficha `byte` (que no puede estar vacía). */
export function tileArt(byte) {
  const owner = ownerOf(byte);
  const exp = expOf(byte);
  if (owner === NEUTRAL) return exp === 1 ? fish() : yarn();
  return cat(owner, exp);
}
