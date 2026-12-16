import { h, replayClass, toast } from '../dom.js';
import { errorText, header } from '../common.js';
import { tileArt, tileName } from '../cats.js';
import { hiss, meow } from '../sound.js';
import { initialBoard, SIZE } from '../../game/board.js';
import { expOf, ownerOf, valueOf, NEUTRAL, PLAYER_A, PLAYER_B } from '../../game/cell.js';
import { applyMove } from '../../game/rules.js';
import { createMatch, ABANDON_MS } from '../../net/match.js';

// Página de la partida. Carga la fila de games y decide qué enseñar:
// la partida en juego, el resumen de una terminada o la opción de unirse.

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

export function gameView(ctx) {
  const { client, params, navigate } = ctx;
  const me = client.session.current().user;
  const cleanups = [];
  let alive = true;

  const main = h('main', { class: 'game-page' }, h('p', { class: 'muted center' }, 'Cargando partida…'));
  ctx.root.append(header(ctx), main);

  const backHome = () => h('a', { class: 'btn btn-primary', href: '/', 'data-link': true }, 'Volver al inicio');
  const message = (title, ...extra) =>
    main.replaceChildren(h('section', { class: 'card center' }, h('h1', {}, title), ...extra, backHome()));

  async function load() {
    let game;
    try {
      game = await client.games.getGame(params.id);
    } catch (err) {
      if (alive) message('No se ha podido cargar la partida', h('p', {}, errorText(err)));
      return;
    }
    if (!alive) return;
    if (!game) return message('Esta partida no existe');

    const isHost = game.host_id === me.id;
    const isGuest = game.guest_id === me.id;
    if (game.status === 'finished' || game.status === 'abandoned') return summary(game);
    if (game.status === 'waiting' && !isHost) return joinPrompt(game);
    if (!isHost && !isGuest) {
      return message('Partida en curso', h('p', {}, `${game.host?.username ?? '?'} contra ${game.guest?.username ?? '?'}. No se puede mirar una partida ajena.`));
    }
    play(game);
  }

  /** Resumen de una partida que ya terminó, con los datos guardados en Postgres. */
  function summary(game) {
    if (!game.guest_id) return message('Partida cancelada', h('p', {}, 'El anfitrión la canceló antes de que entrara nadie.'));
    const names = { [game.host_id]: game.host?.username ?? 'Anfitrión', [game.guest_id]: game.guest?.username ?? 'Invitado' };
    const result = game.winner_id === null ? 'Empate' : game.winner_id === me.id ? '¡Ganaste! 🎉' : `Ganó ${names[game.winner_id]}`;
    message(result,
      h('p', { class: 'summary-scores' }, `${names[game.host_id]} ${game.score_host} · ${game.score_guest} ${names[game.guest_id]}`),
      game.status === 'abandoned' ? h('p', { class: 'muted' }, 'Terminó por abandono.') : null,
    );
  }

  /** Alguien abre el enlace de una partida en espera: puede unirse desde aquí. */
  function joinPrompt(game) {
    const button = h('button', { class: 'btn btn-primary btn-big', type: 'button' }, '🐾 Unirme a la partida');
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const joined = await client.games.joinGame(game.id, me.id, new Date().toISOString());
        if (!joined) return message('Partida ya ocupada', h('p', {}, 'Otra persona se ha unido antes que tú.'));
        load();
      } catch (err) {
        toast(errorText(err), 'error');
        button.disabled = false;
      }
    });
    main.replaceChildren(h('section', { class: 'card center' },
      h('h1', {}, `${game.host?.username ?? 'Alguien'} te reta`),
      h('p', {}, 'Duelo de gatitos de 3 minutos. Tú llevarás los gatos negros.'),
      button,
    ));
  }

  async function play(game) {
    const token = await client.session.getAccessToken();
    if (!alive) return;
    const channel = client.realtime.channel(`game:${game.id}`, { accessToken: token, presenceKey: me.id });
    const match = createMatch({ game, me: me.id, name: me.username ?? 'Jugador', channel, games: client.games });
    const { player } = match;
    const names = { [PLAYER_A]: game.host?.username ?? 'Anfitrión', [PLAYER_B]: game.guest?.username ?? null };

    // --- Estructura de la página ----------------------------------------------
    const chip = (p) => {
      const el = h('div', { class: `chip chip-${p === PLAYER_A ? 'a' : 'b'}${p === player ? ' is-me' : ''}` },
        h('span', { class: 'chip-name' }), h('span', { class: 'chip-score' }, '0'));
      return el;
    };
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
        if (match.role === 'host') {
          const link = `${location.origin}/game/${game.id}`;
          const copy = h('button', { class: 'btn btn-small', type: 'button' }, 'Copiar enlace');
          copy.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(link);
              toast('Enlace copiado');
            } catch {
              toast(link);
            }
          });
          overlay.replaceChildren(h('div', { class: 'overlay-box' },
            h('p', { class: 'overlay-title' }, 'Esperando rival…'),
            h('p', {}, 'Tu partida sale en la página principal. También puedes pasar el enlace:'),
            h('code', { class: 'share-link' }, link),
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
        overlay.replaceChildren(h('div', { class: 'overlay-box' },
          h('p', { class: 'overlay-title' }, title),
          h('p', {}, REASONS[reason] ?? ''),
          h('p', { class: 'summary-scores' }, `${names[PLAYER_A] ?? 'A'} ${v.state.scores[0]} · ${v.state.scores[1]} ${names[PLAYER_B] ?? 'B'}`),
          backHome(),
        ));
      } else {
        overlay.replaceChildren();
        if (!v.opponentPresent) status.textContent = `Tu rival se ha desconectado. Si no vuelve en ${ABANDON_MS / 1000} s, ganas.`;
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
      if ((phase === 'playing' || phase === 'countdown') && !confirm(`Si sales y no vuelves en ${ABANDON_MS / 1000} s, perderás la partida. ¿Salir?`)) return;
      navigate('/');
    });

    cleanups.push(() => {
      // El anfitrión que se va antes de que llegue nadie cancela su partida.
      if (match.role === 'host' && match.view().phase === 'waiting') {
        client.games.cancelGame(game.id, new Date().toISOString()).catch(() => {});
      }
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      match.destroy();
    });

    match.start();
    render();
    board.focus();
  }

  load();
  return () => {
    alive = false;
    cleanups.forEach((fn) => fn());
  };
}
