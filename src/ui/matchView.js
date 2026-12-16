import { h, replayClass, toast } from './dom.js';
import { tileArt, tileName } from './cats.js';
import { hiss, meow } from './sound.js';
import { initialBoard, SIZE } from '../game/board.js';
import { expOf, ownerOf, valueOf, NEUTRAL, PLAYER_A, PLAYER_B } from '../game/cell.js';
import { applyMove } from '../game/rules.js';

// Tablero, marcador, reloj y controles de una partida. Sirve para la partida
// online (net/match.js) y para la de práctica (game/practice.js), porque los
// dos tienen la misma interfaz: start, move, view, onChange y destroy.

const KEYS = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R', w: 'U', s: 'D', a: 'L', d: 'R' };
const SWIPE_PX = 18;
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
 */
export function mountMatchView({ main, match, names, navigate, shareLink, leaveWarning, onReplay, disconnectText }) {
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
  const leave = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Salir de la partida');

  main.replaceChildren(
    h('section', { class: 'scoreboard' }, chips[PLAYER_A], clock, chips[PLAYER_B]),
    status,
    h('div', { class: 'board-wrap' }, board, overlay),
    h('p', { class: 'help muted' }, 'Arrastra tus gatos, o haz clic en uno y usa las flechas (o WASD).'),
    h('div', { class: 'center' }, leave),
  );

  const backHome = () => h('a', { class: 'btn btn-primary', href: '/', 'data-link': true }, 'Volver al inicio');

  // --- Pintar -----------------------------------------------------------------
  let drawn = new Uint8Array(SIZE * SIZE).fill(255); // 255 = nada pintado aún
  let selected = null;
  let lastPhase = null;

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
    status.textContent = '';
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
      overlay.replaceChildren(h('div', { class: 'countdown' }));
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
      if (!v.opponentPresent && disconnectText) status.textContent = disconnectText;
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
    const sim = applyMove({ ...v.state, lastMoveAt: [null, null] }, player, from, dir, v.now);
    const result = match.move(from, dir);
    if (!result.ok) {
      if (result.reason !== 'cooldown') replayClass(board, 'shake');
      return;
    }
    soundFor(sim.delta.c, drawn);
    selected = destination(sim, from);
    render();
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
    if (type === 'delta' && detail.t === 'move' && detail.p !== player) soundFor(detail.c, drawn);
    if (type === 'reject') replayClass(board, 'shake');
    if (type === 'end' && detail.winner === player) meow();
    if (type === 'error') toast('No se ha podido guardar la partida en el servidor.', 'error');
    render();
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
    document.removeEventListener('keydown', onKey);
    match.destroy();
  };
}
