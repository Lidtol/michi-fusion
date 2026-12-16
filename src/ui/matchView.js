import { h, replayClass, toast } from './dom.js';
import { tileArt, tileName } from './cats.js';
import { rulesDetails } from './common.js';
import { hiss, meow } from './sound.js';
import { initialBoard, SIZE } from '../game/board.js';
import { expOf, ownerOf, valueOf, NEUTRAL, PLAYER_A, PLAYER_B } from '../game/cell.js';
import { applyMove } from '../game/rules.js';
import { describeMove, MOVE_NAMES } from '../game/describe.js';

// Tablero, marcador, reloj y controles de una partida. Sirve para la partida
// online (net/match.js) y para la de práctica (game/practice.js), porque los
// dos tienen la misma interfaz: start, move, view, onChange y destroy.

const KEYS = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R', w: 'U', s: 'D', a: 'L', d: 'R' };
const SWIPE_PX = 18;
/** Duración del deslizamiento de un gato, en ms. */
const SLIDE_MS = 140;
/** Cuánto se queda en pantalla una pista bajo el marcador. */
const NOTICE_MS = 2_200;
/** Por qué no vale un movimiento, en palabras. 'cooldown' no se explica: es solo ir demasiado deprisa. */
// Textos cortos: la línea de avisos tiene alto fijo (dos líneas) para que el tablero no se mueva.
const REJECT_TEXT = {
  'no-effect': 'Por ahí no puede: hay borde o algo más grande.',
  'not-yours': 'Ese gato ya no es tuyo.',
  countdown: 'Espera a que acabe la cuenta atrás.',
};
const COLOR = { [PLAYER_A]: 'naranjas', [PLAYER_B]: 'negros' };
const SIDE_TEXT = {
  [PLAYER_A]: 'Tus gatos son los naranjas (empiezan arriba a la izquierda).',
  [PLAYER_B]: 'Tus gatos son los negros (empiezan abajo a la derecha).',
};
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const REASONS = {
  time: 'Se acabó el tiempo',
  tile: '¡Gato legendario!',
  ko: 'KO: un jugador se quedó sin gatos',
  abandon: 'Abandono: el rival se desconectó',
};

const formatClock = (ms) => {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/**
 * Pinta la partida en `main` y devuelve una función para limpiarla.
 * @param {object} options
 * @param {HTMLElement} options.main
 * @param {object} options.match          partida online o de práctica, sin empezar
 * @param {object} options.names          { 1: nombre de A, 2: nombre de B (o null si aún no se sabe) }
 * @param {Function} options.navigate
 * @param {string} [options.shareLink]    enlace para invitar (solo online)
 * @param {string} [options.leaveWarning] aviso al salir con la partida en marcha
 * @param {Function} [options.onReplay]   si existe, la pantalla final ofrece «Otra partida»
 * @param {string} [options.disconnectText] aviso cuando el rival no está conectado
 * @param {boolean} [options.rulesOpen]   enseñar las reglas desplegadas bajo el tablero
 */
export function mountMatchView({ main, match, names, navigate, shareLink, leaveWarning, onReplay, disconnectText, rulesOpen = false }) {
  const { player } = match;

  // --- Estructura de la página ----------------------------------------------
  const chip = (p) =>
    h('div', { class: `chip chip-${p === PLAYER_A ? 'a' : 'b'}${p === player ? ' is-me' : ''}` },
      h('span', { class: 'chip-name' }), h('span', { class: 'chip-score' }, '0'));
  const chips = { [PLAYER_A]: chip(PLAYER_A), [PLAYER_B]: chip(PLAYER_B) };
  const clock = h('div', { class: 'clock', 'aria-label': 'Tiempo restante' }, '3:00');
  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const cells = Array.from({ length: SIZE * SIZE }, (_, i) => h('div', { class: 'cell', 'data-i': i, role: 'gridcell' }));
  const board = h('div', { class: 'board', role: 'grid', 'aria-label': 'Tablero', tabindex: 0 }, ...cells);
  const overlay = h('div', { class: 'overlay' });
  const boardWrap = h('div', { class: 'board-wrap' }, board, overlay);
  const leave = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Salir de la partida');

  main.replaceChildren(
    h('section', { class: 'scoreboard' }, chips[PLAYER_A], clock, chips[PLAYER_B]),
    status,
    boardWrap,
    h('p', { class: 'help muted' }, `${SIDE_TEXT[player]} Arrastra uno, o haz clic en él y usa las flechas (o WASD).`),
    rulesDetails({ open: rulesOpen }),
    h('div', { class: 'center' }, leave),
  );

  const backHome = () => h('a', { class: 'btn btn-primary', href: '/', 'data-link': true }, 'Volver al inicio');

  // --- Pintar -----------------------------------------------------------------
  let drawn = new Uint8Array(SIZE * SIZE).fill(255); // 255 = nada pintado aún
  let selected = null;
  let lastPhase = null;
  let notice = '';
  let noticeTimer = null;

  /** Pista corta en la línea de estado; se borra sola. */
  function showNotice(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notice = '';
      paintStatus(match.view());
    }, NOTICE_MS);
    paintStatus(match.view());
  }

  function paintStatus(v) {
    const away = v.phase === 'playing' && !v.opponentPresent && disconnectText;
    status.textContent = away ? disconnectText : v.phase === 'playing' ? notice : '';
  }

  function paintCell(i, byte) {
    const cell = cells[i];
    if (byte === 0) {
      cell.replaceChildren();
      cell.removeAttribute('title');
      cell.setAttribute('aria-label', 'Vacía');
    } else {
      const owner = ownerOf(byte);
      const tile = h('div', { class: `tile owner-${owner} lvl-${expOf(byte)}` }, tileArt(byte), h('span', { class: 'num' }, String(valueOf(byte))));
      cell.replaceChildren(tile);
      cell.title = tileName(byte);
      cell.setAttribute('aria-label', `${tileName(byte)}${owner === player ? ', tuyo' : ''}`);
      if (drawn[i] !== 255) replayClass(tile, 'pop');
    }
  }

  function render() {
    const v = match.view();
    const now = v.state?.cells ?? initialBoard();
    for (let i = 0; i < now.length; i++) {
      if (now[i] !== drawn[i]) paintCell(i, now[i]);
      const mine = now[i] !== 0 && ownerOf(now[i]) === player;
      cells[i].classList.toggle('mine', mine);
      cells[i].classList.toggle('selected', selected === i);
    }
    drawn = now.slice();
    if (selected !== null && (now[selected] === 0 || ownerOf(now[selected]) !== player)) selected = null;

    names[PLAYER_B] ??= v.opponentName;
    for (const p of [PLAYER_A, PLAYER_B]) {
      chips[p].querySelector('.chip-name').textContent = `${names[p] ?? '…'}${p === player ? ' (tú)' : ''}`;
      chips[p].querySelector('.chip-score').textContent = String(v.state?.scores[p - 1] ?? 0);
    }
    renderOverlay(v);
    renderClock();
  }

  function renderOverlay(v) {
    lastPhase = v.phase;
    overlay.className = `overlay phase-${v.phase}`;
    board.classList.toggle('intro', v.phase === 'countdown');
    paintStatus(v);
    if (v.phase === 'waiting') {
      if (shareLink) {
        const copy = h('button', { class: 'btn btn-small', type: 'button' }, 'Copiar enlace');
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(shareLink);
            toast('Enlace copiado');
          } catch {
            toast(shareLink);
          }
        });
        overlay.replaceChildren(h('div', { class: 'overlay-box' },
          h('p', { class: 'overlay-title' }, 'Esperando rival…'),
          h('p', {}, 'Tu partida sale en la página principal. También puedes pasar el enlace:'),
          h('code', { class: 'share-link' }, shareLink),
          copy,
        ));
      } else {
        overlay.replaceChildren(h('div', { class: 'overlay-box' }, h('p', { class: 'overlay-title' }, 'Conectando con el anfitrión…')));
      }
    } else if (v.phase === 'countdown') {
      overlay.replaceChildren(h('div', { class: 'overlay-box countdown-box' },
        h('div', { class: 'countdown' }),
        h('p', { class: 'side-text' }, SIDE_TEXT[player]),
        h('p', { class: 'muted' }, 'Junta gatos iguales, cómete los pescaditos y adopta a los gatos rivales más pequeños.'),
      ));
    } else if (v.phase === 'finished') {
      const { winner, reason } = v.state.result;
      const title = winner === 0 ? 'Empate' : winner === player ? '¡Has ganado! 🎉' : 'Has perdido 😿';
      const replay = onReplay ? h('button', { class: 'btn', type: 'button', onClick: onReplay }, 'Otra partida') : null;
      overlay.replaceChildren(h('div', { class: 'overlay-box' },
        h('p', { class: 'overlay-title' }, title),
        h('p', {}, REASONS[reason] ?? ''),
        h('p', { class: 'summary-scores' }, `${names[PLAYER_A] ?? 'A'} ${v.state.scores[0]} · ${v.state.scores[1]} ${names[PLAYER_B] ?? 'B'}`),
        replay,
        backHome(),
      ));
    } else {
      overlay.replaceChildren();
    }
  }

  /** Reloj y cuenta atrás, en cada fotograma. */
  function renderClock() {
    const v = match.view();
    if (v.phase !== lastPhase) renderOverlay(v);
    if (!v.state) return;
    const left = v.state.startedAt + v.state.durationMs - v.now;
    clock.textContent = formatClock(v.phase === 'countdown' ? v.state.durationMs : left);
    clock.classList.toggle('hurry', v.phase === 'playing' && left < 20_000);
    if (v.phase === 'countdown') overlay.querySelector('.countdown').textContent = String(Math.ceil((v.state.startedAt - v.now) / 1000));
  }

  let frame = requestAnimationFrame(function loop() {
    renderClock();
    frame = requestAnimationFrame(loop);
  });

  // --- Sonidos ----------------------------------------------------------------
  /** Maullido si se fusiona o captura; bufido si se golpea a un gato rival. */
  function soundFor(changes, before) {
    let sound = null;
    for (let k = 0; k < changes.length; k += 2) {
      const old = before[changes[k]];
      const next = changes[k + 1];
      if (old === 0 || next === 0 || old === 255) continue;
      if (ownerOf(old) !== NEUTRAL && ownerOf(old) !== ownerOf(next)) sound = hiss;
      else sound ??= meow;
    }
    sound?.();
  }

  // --- Qué ha pasado ----------------------------------------------------------------
  /** El gato que acaba en `to` se ve deslizarse desde `from` en vez de aparecer de golpe. */
  function slideTile(from, to, popAtEnd) {
    const tile = cells[to].firstElementChild;
    if (from === to || !tile?.animate || reduceMotion()) return;
    const a = cells[from].getBoundingClientRect();
    const b = cells[to].getBoundingClientRect();
    tile.classList.remove('pop');
    const anim = tile.animate(
      [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }],
      { duration: SLIDE_MS, easing: 'ease-out' },
    );
    if (popAtEnd) anim.onfinish = () => replayClass(tile, 'pop');
  }

  /** Etiqueta flotante sobre una celda: «Achuchón +8». */
  function floatLabel(i, text, mine) {
    const wrap = boardWrap.getBoundingClientRect();
    const r = cells[i].getBoundingClientRect();
    const label = h('span', { class: `float-label${mine ? '' : ' rival'}`, 'aria-hidden': 'true' }, text);
    label.style.top = `${r.top - wrap.top + r.height / 2}px`;
    boardWrap.append(label);
    // Centrada en la casilla, pero sin pasar de los bordes del tablero: si se saliera,
    // aparecería una barra de desplazamiento y movería la página.
    const half = label.offsetWidth / 2;
    const center = r.left - wrap.left + r.width / 2;
    label.style.left = `${Math.min(Math.max(center, half), wrap.width - half)}px`;
    setTimeout(() => label.remove(), 1_100);
  }

  /** Anima un movimiento ya pintado. `before` es el tablero de antes. */
  function showMove(delta, before) {
    if (before.includes(255)) return;
    const d = describeMove(before, delta);
    const mine = delta.p === player;
    slideTile(d.from, d.to, d.kind !== null && d.kind !== 'adopt');
    if (!mine) replayClass(cells[d.to], 'rival-moved');
    if (d.kind) {
      floatLabel(d.hit, `${MOVE_NAMES[d.kind]} +${d.points}`, mine);
      if (!mine && d.kind !== 'snack' && d.kind !== 'hug') showNotice(`¡${names[delta.p] ?? 'Tu rival'} te ha quitado un gato!`);
    }
  }

  // --- Mover --------------------------------------------------------------------
  /** Dónde queda la ficha después de moverla, para que siga seleccionada. */
  function destination(sim, from) {
    const c = sim.delta.c;
    if (!c.some((x, k) => k % 2 === 0 && x === from)) return from; // adoptó sin moverse
    for (let k = 0; k < c.length; k += 2) if (c[k + 1] !== 0 && ownerOf(c[k + 1]) === player) return c[k];
    return null;
  }

  function doMove(from, dir) {
    const v = match.view();
    if (v.phase !== 'playing') return;
    // El tablero de antes se guarda ya: en práctica y en el anfitrión,
    // match.move avisa y repinta antes de volver.
    const before = drawn;
    const sim = applyMove({ ...v.state, lastMoveAt: [null, null] }, player, from, dir, v.now);
    const result = match.move(from, dir);
    if (!result.ok) {
      if (REJECT_TEXT[result.reason]) showNotice(REJECT_TEXT[result.reason]);
      return;
    }
    selected = sim.ok ? destination(sim, from) : null;
    render();
    if (sim.ok) {
      soundFor(sim.delta.c, before);
      showMove(sim.delta, before);
    }
  }

  const cellIndex = (target) => {
    const cell = target.closest?.('.cell');
    return cell ? Number(cell.dataset.i) : null;
  };
  const isMine = (i) => drawn[i] !== 0 && drawn[i] !== 255 && ownerOf(drawn[i]) === player;

  let drag = null;
  board.addEventListener('pointerdown', (event) => {
    const i = cellIndex(event.target);
    if (i === null) return;
    drag = { i, x: event.clientX, y: event.clientY };
    board.setPointerCapture(event.pointerId);
  });
  board.addEventListener('pointerup', (event) => {
    if (!drag) return;
    const { i, x, y } = drag;
    drag = null;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= SWIPE_PX) {
      if (isMine(i)) doMove(i, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
      return;
    }
    // Clic: selecciona un gato propio, o mueve el seleccionado hacia la celda pulsada.
    if (isMine(i)) {
      selected = selected === i ? null : i;
      render();
    } else if (selected !== null) {
      const [sr, sc, r, c] = [Math.floor(selected / SIZE), selected % SIZE, Math.floor(i / SIZE), i % SIZE];
      if (sr === r && sc !== c) doMove(selected, c > sc ? 'R' : 'L');
      else if (sc === c && sr !== r) doMove(selected, r > sr ? 'D' : 'U');
      else showNotice('Solo en línea recta: pulsa en su fila o su columna.');
    } else if (match.view().phase === 'playing') {
      showNotice(drawn[i] === 0 ? `Primero toca uno de tus gatos ${COLOR[player]}.` : `Ese no es tuyo: los tuyos son los ${COLOR[player]}.`);
    }
  });
  board.addEventListener('pointercancel', () => {
    drag = null;
  });

  const onKey = (event) => {
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'Escape') {
      selected = null;
      render();
      return;
    }
    const dir = KEYS[event.key];
    if (!dir || selected === null) return;
    event.preventDefault();
    doMove(selected, dir);
  };
  document.addEventListener('keydown', onKey);

  // --- Eventos de la partida ---------------------------------------------------
  match.onChange((type, detail) => {
    const before = drawn;
    if (type === 'delta' && detail.t === 'move' && detail.p !== player) soundFor(detail.c, before);
    if (type === 'reject' && detail.p === player && REJECT_TEXT[detail.reason]) showNotice(REJECT_TEXT[detail.reason]);
    if (type === 'end' && detail.winner === player) meow();
    if (type === 'error') toast('No se ha podido guardar la partida en el servidor.', 'error');
    render();
    if (type === 'delta' && detail.t === 'move' && detail.p !== player) showMove(detail, before);
  });

  leave.addEventListener('click', () => {
    const { phase } = match.view();
    if (leaveWarning && (phase === 'playing' || phase === 'countdown') && !confirm(leaveWarning)) return;
    navigate('/');
  });

  match.start();
  render();
  board.focus();

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(noticeTimer);
    document.removeEventListener('keydown', onKey);
    match.destroy();
  };
}
