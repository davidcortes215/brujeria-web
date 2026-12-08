// Entry point of the demonstration page (demo/index.html): installs the in-browser
// backend (mock-api.js, which first loads the data: shared between the user's devices when
// the viewer serves `db`, otherwise from this browser), shows the demo ribbon and starts the
// application. The ribbon says where the data is kept (this browser, or a home-screen web app,
// which on iPhone keeps its own data apart from Safari); a home-screen app that had to start
// from the sample data says so once.

import * as demoBuild from '../js/demo.js';
import { h } from '../js/dom.js';
import { icon } from '../js/icons.js';
import { installDemo } from './mock-api.js';

/** [long, short] text after «Demostración» (the short one on narrow screens). */
function ribbonTexts(mode) {
  if (mode === 'shared') return [' · datos compartidos entre tus dispositivos', ' · datos compartidos'];
  const place = demoBuild.demoDataPlace?.() ?? { long: 'en este navegador', short: 'en este navegador' };
  return [` · datos guardados solo ${place.long}`, place.ribbon ?? ` · solo ${place.short}`];
}
const START_NOTICE_DELAY_MS = 1200;

// Contact link of the ribbon (demo only: the real application has no ribbon).
const CONTACT_URL = 'https://brujeria.pro/#contacto';

function contactLink() {
  return h(
    'a.demo-ribbon-link',
    { href: CONTACT_URL, target: '_blank', rel: 'noopener', title: 'Escríbenos (brujeria.pro)' },
    h('span.demo-ribbon-link-long', '¿Lo quieres en tu taller? '),
    h('span.demo-ribbon-link-cta', 'Escríbenos'),
  );
}

function ribbon() {
  const long = h('span.demo-ribbon-long');
  const short = h('span.demo-ribbon-short');
  const setMode = (mode) => {
    const [longText, shortText] = ribbonTexts(mode);
    long.textContent = longText;
    short.textContent = shortText;
  };
  const demo = window.TRACKTOOL_DEMO;
  setMode(demo?.shared ? 'shared' : 'local');
  demo?.onModeChange?.(setMode);
  return h(
    'div.demo-ribbon',
    { role: 'note', 'aria-label': 'Demostración' },
    h('span.demo-ribbon-text', icon('info', { size: 16 }), h('strong', 'Demostración'), long, short),
    contactLink(),
    h(
      'button.demo-ribbon-btn',
      {
        type: 'button',
        title: 'Restablecer: volver a los datos de ejemplo',
        'aria-label': 'Restablecer la demostración (volver a los datos de ejemplo)',
        onClick: () => void demoBuild.confirmResetDemo(),
      },
      icon('refresh', { size: 14 }),
      h('span.demo-ribbon-btn-label', 'Restablecer'),
    ),
  );
}

function bootError() {
  const app = document.getElementById('app');
  if (!app) return;
  app.classList.remove('boot');
  app.removeAttribute('aria-busy');
  app.replaceChildren(
    h(
      'div.noscript',
      h('h1', 'No se ha podido abrir la demostración'),
      h('p', 'Recarga la página. Si el problema continúa, prueba con otro navegador.'),
    ),
  );
}

async function start() {
  document.documentElement.lang = 'es';
  await installDemo();
  document.body.insertBefore(ribbon(), document.getElementById('app'));
  document.body.classList.add('is-demo');
  await import('../js/main.js');
  const notice = demoBuild.demoStartNotice?.() ?? null;
  if (notice) {
    setTimeout(() => {
      import('../js/ui.js')
        .then((ui) => ui.toast(notice, { type: 'info', duration: 0 }))
        .catch(() => {
          // the ribbon already says where the data is kept
        });
    }, START_NOTICE_DELAY_MS);
  }
}

start().catch((err) => {
  console.error(err);
  bootError();
});
