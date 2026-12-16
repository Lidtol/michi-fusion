import { h, toast } from '../dom.js';
import { errorText, header, timeAgo } from '../common.js';

// Página principal: crear partida, partidas en espera y ranking.

/** Las partidas en espera se refrescan solas cada pocos segundos. */
const REFRESH_MS = 4_000;
/** No se listan partidas que llevan más de 10 minutos esperando (anfitrión que se fue). */
const WAITING_MAX_AGE_MS = 10 * 60_000;

/** Semilla aleatoria de 32 bits para el azar de la partida. */
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export function homeView(ctx) {
  const { client, navigate } = ctx;
  const me = client.session.current().user;
  let alive = true;

  const createBtn = h('button', { class: 'btn btn-primary btn-big', type: 'button' }, '🐱 Crear partida');
  const waitingList = h('ul', { class: 'waiting-list', 'aria-live': 'polite' }, h('li', { class: 'muted' }, 'Cargando…'));
  const rankingBody = h('tbody', {}, h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'Cargando…')));

  createBtn.addEventListener('click', async () => {
    createBtn.disabled = true;
    try {
      const game = await client.games.createGame(me.id, randomSeed());
      navigate(`/game/${game.id}`);
    } catch (err) {
      toast(errorText(err), 'error');
      createBtn.disabled = false;
    }
  });

  async function join(game, button) {
    button.disabled = true;
    try {
      const joined = await client.games.joinGame(game.id, me.id, new Date().toISOString());
      if (!joined) {
        toast('Partida ya ocupada: otra persona se ha unido antes.', 'error');
        loadWaiting();
        return;
      }
      navigate(`/game/${game.id}`);
    } catch (err) {
      toast(errorText(err), 'error');
      button.disabled = false;
    }
  }

  function waitingItem(game) {
    const own = game.host_id === me.id;
    const action = own
      ? h('a', { class: 'btn btn-small', href: `/game/${game.id}`, 'data-link': true }, 'Volver')
      : h('button', { class: 'btn btn-small btn-primary', type: 'button' }, 'Unirse');
    if (!own) action.addEventListener('click', () => join(game, action));
    return h('li', { class: 'waiting-item' },
      h('span', { class: 'waiting-host' }, own ? 'Tu partida' : (game.host?.username ?? 'Jugador')),
      h('span', { class: 'muted' }, timeAgo(game.created_at)),
      action,
    );
  }

  async function loadWaiting() {
    try {
      const since = new Date(Date.now() - WAITING_MAX_AGE_MS).toISOString();
      const games = await client.games.listWaiting({ since });
      if (!alive) return;
      waitingList.replaceChildren(
        ...(games.length > 0
          ? games.map(waitingItem)
          : [h('li', { class: 'muted' }, 'No hay partidas esperando. ¡Crea una y comparte el enlace!')]),
      );
    } catch (err) {
      if (alive) waitingList.replaceChildren(h('li', { class: 'form-error' }, errorText(err)));
    }
  }

  async function loadRanking() {
    try {
      const rows = await client.games.getRanking(20);
      if (!alive) return;
      rankingBody.replaceChildren(
        ...(rows.length > 0
          ? rows.map((r) =>
              h('tr', { class: r.username === me.username ? 'is-me' : null },
                h('td', {}, String(r.position)),
                h('td', {}, r.username),
                h('td', {}, String(r.wins)),
                h('td', {}, String(r.games_played)),
                h('td', {}, String(r.best_score)),
              ))
          : [h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'Todavía nadie ha terminado una partida.'))]),
      );
    } catch (err) {
      if (alive) rankingBody.replaceChildren(h('tr', {}, h('td', { colspan: 5, class: 'form-error' }, errorText(err))));
    }
  }

  ctx.root.append(
    header(ctx),
    h('main', { class: 'home' },
      h('section', { class: 'card hero' },
        h('h1', {}, `¡Hola, ${me.username ?? 'michi'}!`),
        h('p', {}, 'Junta gatos iguales para que crezcan, cómete los pescaditos y adopta a los gatos rivales más pequeños. Gana quien tenga más puntos en 3 minutos.'),
        h('div', { class: 'hero-actions' },
          createBtn,
          h('a', { class: 'btn btn-big', href: '/practice', 'data-link': true }, '🤖 Practicar contra el bot'),
        ),
        h('details', { class: 'rules' },
          h('summary', {}, 'Cómo se juega'),
          h('ul', {},
            h('li', {}, 'Arrastra uno de tus gatos (o haz clic y usa las flechas): se desliza hasta chocar.'),
            h('li', {}, 'Achuchón: dos gatos tuyos iguales se juntan y suben de nivel.'),
            h('li', {}, 'Merienda: comerte un pescadito o un ovillo de tu mismo valor.'),
            h('li', {}, 'Bufido: atacar a un gato rival de tu mismo nivel. Gana quien ataca.'),
            h('li', {}, 'Adopción: tu gato adopta a un gato rival más pequeño.'),
            h('li', {}, 'Un gato legendario (1024) gana al instante. Si te quedas sin gatos, pierdes.'),
          ),
        ),
      ),
      h('section', { class: 'card' }, h('h2', {}, 'Partidas esperando rival'), waitingList),
      h('section', { class: 'card' },
        h('h2', {}, 'Ranking'),
        h('table', { class: 'ranking' },
          h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Jugador'), h('th', {}, 'Victorias'), h('th', {}, 'Partidas'), h('th', {}, 'Mejor'))),
          rankingBody,
        ),
      ),
    ),
  );

  loadWaiting();
  loadRanking();
  const timer = setInterval(loadWaiting, REFRESH_MS);
  return () => {
    alive = false;
    clearInterval(timer);
  };
}
