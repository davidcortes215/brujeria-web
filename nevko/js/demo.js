// Demonstration build switch. The published demo (demo/, scripts/build-demo.js) sets
// window.TRACKTOOL_DEMO before main.js loads: `true`, or an object with helpers
// ({ adminPin, operatorPin(id), shared, createdSample, summary(), reset(), empty(), deviceCopy(),
// uploadDeviceCopy() }).
// `shared` is true when the demo data is shared between the user's devices (the published
// page's shared store), false when it is kept on this device only. The installed application
// never sets it, so every function here is a no-op there.

function config() {
  try {
    return globalThis.TRACKTOOL_DEMO ?? null;
  } catch {
    return null;
  }
}

/** True in the browser-only demonstration (no server behind the API). */
export function isDemo() {
  return Boolean(config());
}

/** PIN hint for the sign-in screens of the demo: 'admin' or an operator id. Null when unknown. */
export function demoPin(target) {
  const demo = config();
  if (!demo || typeof demo !== 'object') return null;
  try {
    const pin = target === 'admin' ? demo.adminPin : demo.operatorPin?.(target);
    return typeof pin === 'string' && pin ? pin : null;
  } catch {
    return null;
  }
}

/** True when the demo data is shared between the user's devices (false: this device only). */
export function isSharedDemo() {
  const demo = config();
  try {
    return Boolean(demo && typeof demo === 'object' && demo.shared);
  } catch {
    return false;
  }
}

/** True when the page runs as a web app opened from the home screen (its own window, no browser bar). */
export function isStandaloneApp() {
  try {
    if (globalThis.navigator?.standalone === true) return true;
    return Boolean(globalThis.matchMedia?.('(display-mode: standalone)').matches);
  } catch {
    return false;
  }
}

/** iPhone or iPad (an iPad may say it is a Mac): its home-screen web apps keep their data apart from Safari. */
function isAppleMobile() {
  try {
    const nav = globalThis.navigator;
    return /iPhone|iPad|iPod/.test(nav?.userAgent ?? '') || (/Macintosh/.test(nav?.userAgent ?? '') && nav?.maxTouchPoints > 1);
  } catch {
    return false;
  }
}

/**
 * Where this demo keeps its data when it is not shared: { long, short, from, ribbon }
 * ('en este navegador', or 'en esta app' for a home-screen web app, which on iPhone keeps its
 * data apart from Safari). `ribbon` is the short text of the ribbon on phones.
 */
export function demoDataPlace() {
  if (!isStandaloneApp()) {
    return { long: 'en este navegador', short: 'en este navegador', from: 'de este navegador', ribbon: ' · solo en este navegador' };
  }
  if (isAppleMobile()) {
    // Not «aparte de Safari»: it is often read as «además de Safari», the opposite.
    return { long: 'en esta app, no en Safari', short: 'en esta app', from: 'de esta app', ribbon: ' · solo en esta app' };
  }
  return { long: 'en esta app', short: 'en esta app', from: 'de esta app', ribbon: ' · solo en esta app' };
}

/** iPhone home-screen app: a sentence of its own saying that Safari keeps its data ('' elsewhere). */
function safariUnchanged() {
  return isStandaloneApp() && isAppleMobile() ? ' Lo que tengas en Safari no cambia.' : '';
}

/**
 * Notice for a visit that had to create the sample data, or null: a home-screen web app on
 * iPhone starts with the sample data even when Safari has the user's own data.
 */
export function demoStartNotice() {
  const demo = config();
  try {
    if (!demo || typeof demo !== 'object' || demo.shared || !demo.createdSample) return null;
  } catch {
    return null;
  }
  if (!isStandaloneApp() || !isAppleMobile()) return null;
  return 'Esta app de la pantalla de inicio no comparte sus datos con Safari: empieza con los datos de ejemplo.';
}

/** What the demo data holds now ({ sample, tools, inUse, imports, history }), or null. */
function demoSummary() {
  const demo = config();
  try {
    return typeof demo?.summary === 'function' ? demo.summary() : null;
  } catch {
    return null;
  }
}

/** True when the demo can be reset to its sample data. */
export function canResetDemo() {
  const demo = config();
  return Boolean(demo && typeof demo === 'object' && typeof demo.reset === 'function');
}

/** Restores the sample data of the demo (reloads the page). */
export function resetDemo() {
  const demo = config();
  if (demo && typeof demo.reset === 'function') demo.reset();
}

/** True when the demo can start without tools (to try a real catalogue). */
export function canEmptyDemo() {
  const demo = config();
  return Boolean(demo && typeof demo === 'object' && typeof demo.empty === 'function');
}

/** Asks for confirmation (app dialog) and empties the demo catalogue (reloads the page). */
export async function confirmEmptyDemo() {
  if (!canEmptyDemo()) return;
  const shared = isSharedDemo();
  const { confirm, toast } = await import('./ui.js');
  const ok = await confirm({
    title: '¿Empezar sin útiles?',
    message: shared
      ? 'Se borran los útiles, préstamos, listas e historial en todos tus dispositivos donde esté abierta la demostración. Los operarios se mantienen. Después podrás importar tu listado en Importar.'
      : `Se borran ${demoDataPlace().from} los útiles, préstamos, listas e historial. Los operarios se mantienen. Después podrás importar tu listado en Importar.`,
    confirmLabel: 'Vaciar catálogo',
    icon: 'trash',
    danger: true,
  });
  if (!ok) return;
  if (shared) toast('Vaciando el catálogo en todos tus dispositivos…', { duration: 0 });
  config().empty();
}

/**
 * Text of the reset dialog, with what is lost in figures: 'Se perderán 1500 útiles, 3 préstamos,
 * 1 importación y el historial de préstamos de este navegador. Después se cargan de nuevo los datos
 * de ejemplo, con sus operarios y su PIN.' ('Se perderá el historial…' for one singular item). On
 * the sample catalogue, only the changes made to it are lost. In the iPhone home-screen app the
 * place is 'esta app' and a last sentence says that Safari keeps its data. `fmt` is js/fmt.js
 * (passed in: this module loads it only when needed).
 */
export function demoResetMessage(fmt, shared = isSharedDemo()) {
  const where = shared ? 'en todos tus dispositivos donde esté abierta la demostración' : demoDataPlace().from;
  const safari = shared ? '' : safariUnchanged();
  const summary = demoSummary();
  if (!summary || summary.sample) {
    return shared
      ? `Se descartan los cambios (préstamos, operarios…) ${where} y se cargan de nuevo los datos de ejemplo.`
      : `Se descartan los cambios hechos ${demoDataPlace().short} (préstamos, operarios…) y se cargan de nuevo los datos de ejemplo.${safari}`;
  }
  // [text, singular]: the verb agrees with a list of one singular item ('Se perderá el historial').
  const parts = [
    summary.tools ? [fmt.tools(summary.tools), summary.tools === 1] : null,
    summary.inUse ? [fmt.count(summary.inUse, 'préstamo', 'préstamos'), summary.inUse === 1] : null,
    summary.imports ? [fmt.count(summary.imports, 'importación', 'importaciones'), summary.imports === 1] : null,
    summary.history ? ['el historial de préstamos', true] : null, // not just «el historial … de este navegador» (browsing history)
  ].filter(Boolean);
  // The sample data replaces the operators and the admin PIN too (they are not in the counts).
  const withPeople = 'con sus operarios y su PIN';
  if (!parts.length) {
    return shared
      ? `Se cargan de nuevo los datos de ejemplo, ${withPeople}, ${where}.`
      : `Se cargan de nuevo ${demoDataPlace().short} los datos de ejemplo, ${withPeople}.${safari}`;
  }
  const texts = parts.map(([text]) => text);
  const list = texts.length === 1 ? texts[0] : `${texts.slice(0, -1).join(', ')} y ${texts.at(-1)}`;
  const verb = parts.length === 1 && parts[0][1] ? 'Se perderá' : 'Se perderán';
  return `${verb} ${list} ${where}. Después se cargan de nuevo los datos de ejemplo, ${withPeople}.${safari}`;
}

/** Asks for confirmation (app dialog), with what is lost in figures, and resets the demo. */
export async function confirmResetDemo() {
  if (!canResetDemo()) return;
  const shared = isSharedDemo();
  const [{ confirm, toast }, fmt] = await Promise.all([import('./ui.js'), import('./fmt.js')]);
  const ok = await confirm({
    title: '¿Volver a los datos de ejemplo?',
    message: demoResetMessage(fmt, shared),
    confirmLabel: 'Restablecer',
    icon: 'refresh',
    danger: true,
  });
  if (!ok) return;
  if (shared) toast('Restableciendo la demostración en todos tus dispositivos…', { duration: 0 });
  resetDemo();
}

/**
 * Shared demo only: the data this device had before sharing, as a sentence for Ajustes
 * ('guardada el 28/09/2026 20:15: 12 operarios y 150 útiles'), or null when there is none.
 */
export function demoDeviceCopy() {
  const demo = config();
  if (!isSharedDemo() || typeof demo.deviceCopy !== 'function') return null;
  let copy = null;
  try {
    copy = demo.deviceCopy();
  } catch {
    return null;
  }
  if (!copy) return null;
  const saved = copy.savedAt ? new Date(copy.savedAt) : null;
  const pad = (n) => String(n).padStart(2, '0');
  const when =
    saved && !Number.isNaN(saved.getTime())
      ? `guardada el ${pad(saved.getDate())}/${pad(saved.getMonth() + 1)}/${saved.getFullYear()} ${pad(saved.getHours())}:${pad(saved.getMinutes())}`
      : 'guardada antes de compartir';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return `${when}: ${plural(copy.operators, 'operario', 'operarios')} y ${plural(copy.tools, 'útil', 'útiles')}`;
}

/** Asks for confirmation and replaces the shared data with this device's copy (reloads). */
export async function confirmUploadDeviceCopy() {
  const demo = config();
  const summary = demoDeviceCopy();
  if (!summary || typeof demo.uploadDeviceCopy !== 'function') return;
  const { confirm, toast } = await import('./ui.js');
  const ok = await confirm({
    title: '¿Subir los datos de este dispositivo?',
    message: `Los datos compartidos se sustituyen en todos tus dispositivos por la copia de este (${summary}). Los demás dispositivos tendrán que volver a identificarse.`,
    confirmLabel: 'Subir datos',
    icon: 'upload',
    danger: true,
  });
  if (!ok) return;
  const busy = toast('Subiendo los datos de este dispositivo…', { duration: 0 });
  const done = await demo.uploadDeviceCopy();
  if (!done) busy.dismiss(); // the store explains what failed
}
