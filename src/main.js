// Punto de entrada: crea el cliente de Supabase con las implementaciones reales
// del navegador (fetch, localStorage, WebSocket) y arranca el router.
import './ui/styles.css';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { createClient } from './net/client.js';
import { createRouter } from './ui/router.js';
import { h } from './ui/dom.js';
import { loginView, registerView } from './ui/views/auth.js';
import { homeView } from './ui/views/home.js';
import { gameView } from './ui/views/game.js';
import { practiceView } from './ui/views/practice.js';

const root = document.querySelector('#app');

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  root.append(h('main', { class: 'auth' }, h('section', { class: 'card' },
    h('h1', {}, 'Falta la configuración'),
    h('p', {}, 'Crea el archivo .env a partir de .env.example con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY, y reinicia npm run dev.'),
  )));
} else {
  const client = createClient({
    url: SUPABASE_URL,
    apiKey: SUPABASE_ANON_KEY,
    fetch: (...args) => fetch(...args),
    storage: localStorage,
    createSocket: (url) => new WebSocket(url),
  });

  const router = createRouter({
    root,
    context: { client },
    isLoggedIn: () => client.session.current() !== null,
    routes: [
      { path: '/login', view: loginView, access: 'guest' },
      { path: '/register', view: registerView, access: 'guest' },
      { path: '/', view: homeView, access: 'auth' },
      { path: '/game/:id', view: gameView, access: 'auth' },
      { path: '/practice', view: practiceView, access: 'any' },
    ],
  });

  // Si la sesión caduca y no se puede renovar, vuelta al login.
  client.session.subscribe((session) => {
    if (!session && router.current()?.access === 'auth') router.navigate('/login');
  });

  router.start();
}
