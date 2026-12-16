import { h, toast } from '../dom.js';
import { errorText, header } from '../common.js';
import { mountMatchView } from '../matchView.js';
import { PLAYER_A, PLAYER_B } from '../../game/cell.js';
import { createMatch, ABANDON_MS } from '../../net/match.js';

// Página de la partida. Carga la fila de games y decide qué enseñar:
// la partida en juego, el resumen de una terminada o la opción de unirse.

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
    const unmount = mountMatchView({
      main,
      match,
      navigate,
      names: { [PLAYER_A]: game.host?.username ?? 'Anfitrión', [PLAYER_B]: game.guest?.username ?? null },
      shareLink: match.role === 'host' ? `${location.origin}/game/${game.id}` : null,
      leaveWarning: `Si sales y no vuelves en ${ABANDON_MS / 1000} s, perderás la partida. ¿Salir?`,
      disconnectText: `Tu rival se ha desconectado. Si no vuelve en ${ABANDON_MS / 1000} s, ganas.`,
    });

    cleanups.push(() => {
      // El anfitrión que se va antes de que llegue nadie cancela su partida.
      if (match.role === 'host' && match.view().phase === 'waiting') {
        client.games.cancelGame(game.id, new Date().toISOString()).catch(() => {});
      }
      unmount();
    });
  }

  load();
  return () => {
    alive = false;
    cleanups.forEach((fn) => fn());
  };
}
