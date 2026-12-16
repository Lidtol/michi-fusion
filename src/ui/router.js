// Router del cliente con la History API: las URLs son normales (/game/abc) y
// vercel.json reescribe cualquier ruta a index.html para que recargar funcione.
//
// Cada ruta tiene una vista: una función que pinta en `root` y devuelve otra
// función para limpiar (parar temporizadores, salir del canal…) al irse.

/** Convierte '/game/:id' en una expresión regular y la lista de parámetros. */
function compile(path) {
  const keys = [];
  const pattern = path.replace(/:(\w+)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  return { regex: new RegExp(`^${pattern}/?$`), keys };
}

/**
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {Array} options.routes  [{ path, view, access: 'auth' | 'guest' | 'any' }]
 * @param {Function} options.isLoggedIn
 * @param {object} options.context  se pasa a cada vista (client, etc.)
 */
export function createRouter({ root, routes, isLoggedIn, context }) {
  const compiled = routes.map((route) => ({ ...route, ...compile(route.path) }));
  let cleanup = null;
  let current = null;

  function match(pathname) {
    for (const route of compiled) {
      const found = route.regex.exec(pathname);
      if (found) {
        const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(found[i + 1])]));
        return { route, params };
      }
    }
    return null;
  }

  function render() {
    const found = match(location.pathname);
    if (!found) return navigate('/', { replace: true });
    const { route, params } = found;

    // Rutas privadas sin sesión: al login, recordando adónde se quería ir.
    if (route.access === 'auth' && !isLoggedIn()) {
      const next = encodeURIComponent(location.pathname);
      return navigate(`/login?next=${next}`, { replace: true });
    }
    // Login y registro con sesión: a la página principal.
    if (route.access === 'guest' && isLoggedIn()) return navigate('/', { replace: true });

    cleanup?.();
    cleanup = null;
    current = route;
    root.replaceChildren();
    window.scrollTo(0, 0);
    const query = new URLSearchParams(location.search);
    cleanup = route.view({ ...context, root, params, query, navigate }) ?? null;
  }

  function navigate(path, { replace = false } = {}) {
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
    render();
  }

  // Los enlaces internos (<a data-link>) cambian de vista sin recargar la página.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-link]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate(link.getAttribute('href'));
  });
  window.addEventListener('popstate', render);

  return { start: render, navigate, current: () => current };
}

/** Solo deja volver a rutas internas (evita redirecciones a otra web con ?next=). */
export const safeNext = (value) => (value && value.startsWith('/') && !value.startsWith('//') ? value : '/');
