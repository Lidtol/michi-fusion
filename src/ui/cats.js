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
  [PLAYER_A]: { fur: '#ff9f43', stripe: '#b94f13', inner: '#ffe0a6', eye: '#243238', nose: '#d84f70', shade: '#db6d2b' },
  2: { fur: '#292b38', stripe: '#151923', inner: '#aaa6c9', eye: '#ffe66d', nose: '#ff91a4', shade: '#55546b' },
};

const pixel = (x, y, width, height, fill, extra = {}) =>
  s('rect', { x, y, width, height, fill, ...extra });

/** Nombre legible de una ficha, para el title y los lectores de pantalla. */
export function tileName(byte) {
  const exp = expOf(byte);
  const name = ownerOf(byte) === NEUTRAL ? (NEUTRAL_NAMES[exp] ?? 'Premio') : CAT_NAMES[exp];
  return `${name} (${valueOf(byte)})`;
}

function fish() {
  return s('svg', { viewBox: '0 0 100 100', class: 'art' },
    pixel(28, 29, 34, 8, '#24414b'), pixel(19, 37, 51, 26, '#24414b'),
    pixel(28, 63, 34, 8, '#24414b'), pixel(68, 37, 13, 8, '#24414b'),
    pixel(77, 29, 10, 8, '#24414b'), pixel(77, 45, 10, 10, '#24414b'), pixel(77, 63, 10, 8, '#24414b'),
    pixel(29, 37, 38, 26, '#55b9d1'), pixel(67, 45, 10, 10, '#55b9d1'),
    pixel(37, 45, 8, 8, '#d7f8e9'), pixel(24, 45, 6, 6, '#20343a'),
    pixel(45, 37, 7, 7, '#8ce0df'), pixel(53, 63, 16, 5, '#24414b'),
    pixel(75, 17, 5, 5, '#fff3b0'), pixel(83, 11, 4, 4, '#fff3b0'),
  );
}

function yarn() {
  return s('svg', { viewBox: '0 0 100 100', class: 'art' },
    pixel(37, 17, 26, 8, '#633653'), pixel(25, 25, 50, 8, '#633653'),
    pixel(17, 33, 66, 34, '#633653'), pixel(25, 67, 50, 8, '#633653'), pixel(37, 75, 26, 8, '#633653'),
    pixel(37, 25, 26, 8, '#f17aa7'), pixel(25, 33, 50, 34, '#f17aa7'), pixel(33, 67, 34, 8, '#f17aa7'),
    pixel(25, 41, 50, 6, '#bd4e84'), pixel(33, 53, 50, 6, '#bd4e84'),
    pixel(41, 33, 8, 34, '#bd4e84'), pixel(53, 29, 7, 18, '#ffb2c8'),
    pixel(71, 66, 13, 6, '#633653'), pixel(80, 72, 8, 9, '#633653'),
    pixel(75, 62, 10, 6, '#f17aa7'), pixel(84, 70, 5, 8, '#f17aa7'),
  );
}

/** Sprite de gato a bloques. El nivel cambia la silueta y añade accesorios. */
function cat(owner, exp) {
  const c = PALETTE[owner];
  const wide = exp >= 4;
  const x = wide ? 13 : 17;
  const width = wide ? 74 : 66;
  const parts = [
    // Orejas y cabeza con contorno oscuro de un píxel.
    pixel(18, 19, 20, 27, '#202a31'), pixel(22, 10, 12, 9, '#202a31'),
    pixel(62, 19, 20, 27, '#202a31'), pixel(66, 10, 12, 9, '#202a31'),
    pixel(23, 16, 11, 25, c.fur), pixel(66, 16, 11, 25, c.fur),
    pixel(27, 21, 7, 15, c.inner), pixel(66, 21, 7, 15, c.inner),
    pixel(x, 35, width, 43, '#202a31'), pixel(x + 5, 40, width - 10, 37, c.fur),
    pixel(x + 9, 70, width - 18, 8, '#202a31'), pixel(x + 13, 73, width - 26, 5, c.fur),
    // Mechón, ojos, hocico y bigotes cuadrados.
    pixel(38, 35, 7, 5, c.stripe), pixel(47, 31, 7, 9, c.stripe), pixel(56, 35, 7, 5, c.stripe),
    pixel(33, 53, 9, 11, '#202a31'), pixel(58, 53, 9, 11, '#202a31'),
    pixel(35, 54, 4, 4, '#fffdf2'), pixel(60, 54, 4, 4, '#fffdf2'),
    pixel(44, 64, 12, 5, c.inner), pixel(47, 61, 6, 5, c.nose),
    pixel(47, 68, 3, 5, c.stripe), pixel(41, 71, 7, 3, c.stripe), pixel(52, 71, 7, 3, c.stripe),
    pixel(17, 65, 17, 2, c.inner), pixel(14, 71, 17, 2, c.inner),
    pixel(66, 65, 17, 2, c.inner), pixel(69, 71, 17, 2, c.inner),
    pixel(x + 5, 44, 8, 5, c.shade),
  ];
  if (exp === 6) {
    // Ninja: cinta roja y dos puntas que ondean.
    parts.push(pixel(15, 44, 70, 7, '#bd2938'));
    parts.push(pixel(84, 44, 9, 4, '#bd2938'), pixel(89, 48, 7, 4, '#bd2938'));
    parts.push(pixel(19, 45, 62, 2, '#f06b68'));
  }
  if (exp === 7) {
    // Sabio: gafas cuadradas, grandes y de alto contraste.
    for (const [gx, gy, gw, gh] of [[29, 49, 17, 17], [54, 49, 17, 17]]) {
      parts.push(pixel(gx, gy, gw, 3, '#173e49'), pixel(gx, gy + gh - 3, gw, 3, '#173e49'));
      parts.push(pixel(gx, gy + 3, 3, gh - 6, '#173e49'), pixel(gx + gw - 3, gy + 3, 3, gh - 6, '#173e49'));
    }
    parts.push(pixel(46, 54, 8, 3, '#173e49'));
    parts.push(pixel(33, 52, 5, 4, '#c5f5ee'), pixel(58, 52, 5, 4, '#c5f5ee'));
  }
  if (exp >= 8) {
    // Rey y emperador: corona escalonada; nivel 512 suma una gema.
    parts.push(pixel(29, 25, 42, 10, '#70400d'), pixel(25, 21, 9, 12, '#70400d'));
    parts.push(pixel(36, 17, 8, 10, '#70400d'), pixel(46, 9, 8, 18, '#70400d'));
    parts.push(pixel(56, 17, 8, 10, '#70400d'), pixel(66, 21, 9, 12, '#70400d'));
    parts.push(pixel(31, 26, 38, 6, '#ffd34e'), pixel(28, 22, 4, 8, '#ffd34e'));
    parts.push(pixel(38, 18, 4, 9, '#ffd34e'), pixel(48, 12, 4, 15, '#ffd34e'));
    parts.push(pixel(58, 18, 4, 9, '#ffd34e'), pixel(68, 22, 4, 8, '#ffd34e'));
    if (exp >= 9) parts.push(pixel(47, 27, 7, 5, '#b43c82'), pixel(49, 26, 3, 7, '#f5a1d0'));
  }
  if (exp >= 10) {
    // Legendario: aura dorada pixelada con destellos en las cuatro esquinas.
    parts.unshift(
      pixel(8, 42, 6, 14, '#ffd34e'), pixel(86, 42, 6, 14, '#ffd34e'),
      pixel(43, 3, 14, 5, '#ffd34e'), pixel(43, 88, 14, 5, '#ffd34e'),
      pixel(17, 17, 7, 7, '#fff0a3'), pixel(76, 17, 7, 7, '#fff0a3'),
      pixel(17, 76, 7, 7, '#fff0a3'), pixel(76, 76, 7, 7, '#fff0a3'),
    );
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
