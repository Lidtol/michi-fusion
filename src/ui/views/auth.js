import { h } from '../dom.js';
import { errorText, header } from '../common.js';
import { safeNext } from '../router.js';

// Login y registro. Los dos formularios se parecen, así que comparten código.

function field({ label, name, type = 'text', autocomplete, minlength, maxlength, pattern, hint }) {
  const id = `f-${name}`;
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('input', { id, name, type, autocomplete, required: true, minlength, maxlength, pattern }),
    hint ? h('small', { class: 'hint' }, hint) : null,
  );
}

function authPage(ctx, { title, fields, submitText, footer, onSubmit }) {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, submitText);
  const form = h('form', { class: 'card auth-card', novalidate: false }, h('h1', {}, title), ...fields.map(field), error, submit, footer);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    try {
      await onSubmit(data, error);
    } catch (err) {
      error.textContent = errorText(err);
    } finally {
      submit.disabled = false;
    }
  });

  ctx.root.append(header(ctx), h('main', { class: 'auth' }, h('p', { class: 'tagline' }, 'Duelos de gatitos en tiempo real'), form));
  form.querySelector('input').focus();
}

export function loginView(ctx) {
  const next = safeNext(ctx.query.get('next'));
  const registerHref = next === '/' ? '/register' : `/register?next=${encodeURIComponent(next)}`;
  authPage(ctx, {
    title: 'Entrar',
    submitText: 'Entrar',
    fields: [
      { label: 'Email', name: 'email', type: 'email', autocomplete: 'email' },
      { label: 'Contraseña', name: 'password', type: 'password', autocomplete: 'current-password' },
    ],
    footer: h('p', { class: 'form-footer' },
      '¿No tienes cuenta? ', h('a', { href: registerHref, 'data-link': true }, 'Regístrate'),
      h('br'), 'O ', h('a', { href: '/practice', 'data-link': true }, 'practica contra el bot'), ' sin cuenta.',
    ),
    async onSubmit({ email, password }) {
      await ctx.client.session.signIn({ email, password });
      ctx.navigate(next);
    },
  });
}

export function registerView(ctx) {
  const next = safeNext(ctx.query.get('next'));
  const loginHref = next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
  authPage(ctx, {
    title: 'Crear cuenta',
    submitText: 'Registrarme',
    fields: [
      {
        label: 'Nombre de usuario', name: 'username', autocomplete: 'username', minlength: 3, maxlength: 20,
        pattern: '[A-Za-z0-9_\\-]{3,20}', hint: 'De 3 a 20 letras, números, - o _. Es el nombre que verá tu rival.',
      },
      { label: 'Email', name: 'email', type: 'email', autocomplete: 'email' },
      { label: 'Contraseña', name: 'password', type: 'password', autocomplete: 'new-password', minlength: 6, hint: 'Mínimo 6 caracteres.' },
    ],
    footer: h('p', { class: 'form-footer' }, '¿Ya tienes cuenta? ', h('a', { href: loginHref, 'data-link': true }, 'Entra')),
    async onSubmit({ username, email, password }, error) {
      const { needsConfirmation } = await ctx.client.session.signUp({ username: username.trim(), email, password });
      if (needsConfirmation) {
        error.classList.add('form-ok');
        error.textContent = 'Cuenta creada. Te hemos enviado un email: confírmalo y después entra.';
        return;
      }
      ctx.navigate(next);
    },
  });
}
