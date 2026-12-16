import { h } from '../dom.js';
import { header } from '../common.js';
import { mountMatchView } from '../matchView.js';
import { createPractice, BOT_NAME } from '../../game/practice.js';
import { PLAYER_A, PLAYER_B } from '../../game/cell.js';

// Partida de práctica contra el bot. Funciona sin sesión y sin conexión con
// Supabase: todo pasa en el navegador y no se guarda nada.

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export function practiceView(ctx) {
  const user = ctx.client.session.current()?.user;
  const main = h('main', { class: 'game-page' });
  ctx.root.append(header(ctx), h('p', { class: 'practice-badge center' }, '🤖 Modo práctica: esta partida no cuenta para el ranking'), main);

  let unmount = null;
  function play() {
    unmount?.();
    unmount = mountMatchView({
      main,
      match: createPractice({ seed: randomSeed() }),
      navigate: ctx.navigate,
      names: { [PLAYER_A]: user?.username ?? 'Tú', [PLAYER_B]: BOT_NAME },
      onReplay: play,
      rulesOpen: true,
    });
  }
  play();

  return () => unmount();
}
