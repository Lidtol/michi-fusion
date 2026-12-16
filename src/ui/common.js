import { h } from './dom.js';
import { isMuted, setMuted } from './sound.js';

// Piezas que comparten varias vistas: cabecera y textos de error.

/** Traduce los errores de Supabase (en inglés) a mensajes para el usuario. */
export function errorText(err) {
  if (!err) return 'Ha ocurrido un error.';
  if (err.status === 0) return 'Sin conexión con el servidor. Revisa tu conexión a internet.';
  if (err.status === 429) return 'Demasiados intentos. Espera un poco y vuelve a probar.';
  const msg = String(err.message ?? '');
  const known = [
    [/invalid login credentials/i, 'Email o contraseña incorrectos.'],
    [/email not confirmed/i, 'Tienes que confirmar tu email antes de entrar (mira tu correo).'],
    [/already registered|already exists/i, 'Ya existe una cuenta con ese email.'],
    [/database error saving new user/i, 'Ese nombre de usuario ya está cogido o no es válido.'],
    [/password should be at least/i, 'La contraseña es demasiado corta (mínimo 6 caracteres).'],
    [/unable to validate email|invalid format/i, 'El email no es válido.'],
    [/signups not allowed/i, 'El registro está desactivado en este momento.'],
  ];
  for (const [pattern, text] of known) if (pattern.test(msg)) return text;
  return msg || 'Ha ocurrido un error.';
}

/** Reglas plegables. Se usan en la portada y debajo del tablero. */
export function rulesDetails({ open = false } = {}) {
  return h('details', { class: 'rules', open },
    h('summary', {}, 'Cómo se juega'),
    h('ul', {},
      h('li', {}, 'Arrastra uno de tus gatos (o haz clic en él y usa las flechas). Va en línea recta y se desliza hasta chocar.'),
      h('li', {}, h('strong', {}, 'Achuchón:'), ' dos gatos tuyos iguales se juntan y suben de nivel.'),
      h('li', {}, h('strong', {}, 'Merienda:'), ' tu gato se come un pescadito (2) o un ovillo (4) de su mismo valor.'),
      h('li', {}, h('strong', {}, 'Adopción:'), ' tu gato choca con un gato rival más pequeño y se lo queda.'),
      h('li', {}, 'Si choca con algo más grande, o con un gato rival de su mismo nivel, solo se para al lado.'),
      h('li', {}, 'Gana quien tenga más puntos a los 3 minutos, o quien forme un gato legendario (1024).'),
      h('li', {}, 'Si te quedas sin gatos no pierdes: en el siguiente reparto recibes otro gatito.'),
    ),
  );
}

/** Cabecera con el logo, el usuario, el sonido y el botón de salir. */
export function header({ client, navigate }) {
  const user = client.session.current()?.user;
  const sound = h('button', { class: 'btn btn-ghost', type: 'button', title: 'Activar o silenciar el sonido' });
  const paintSound = () => {
    sound.textContent = isMuted() ? '🔇' : '🔊';
    sound.setAttribute('aria-label', isMuted() ? 'Activar sonido' : 'Silenciar');
  };
  paintSound();
  sound.addEventListener('click', () => {
    setMuted(!isMuted());
    paintSound();
  });

  const logout = h('button', {
    class: 'btn btn-ghost',
    type: 'button',
    onClick: async () => {
      await client.session.signOut();
      navigate('/login');
    },
  }, 'Salir');

  return h('header', { class: 'topbar' },
    h('a', { href: '/', 'data-link': true, class: 'logo' }, h('span', { 'aria-hidden': 'true' }, '🐾'), ' Michi Fusión'),
    user ? h('div', { class: 'topbar-user' }, h('span', { class: 'username' }, user.username ?? user.email), sound, logout) : null,
  );
}

/** Tiempo relativo corto: «hace 2 min». */
export function timeAgo(iso, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'ahora mismo';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.round(m / 60)} h`;
}
