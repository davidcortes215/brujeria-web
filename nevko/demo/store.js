// State of the demonstration backend, in one of two modes (initStore() picks it once per page):
//
//   shared  The artifact's `db` capability answered (shared.js): the state lives in documents
//           shared by every device where the published page is open, so the admin on the
//           computer and the operators on their phones use the same data live. The state is
//           kept in memory, changed under a lease (beginChange()) and mirrored to localStorage,
//           so a later visit without `db` still has recent data.
//   local   No `db` (a plain copy of the page, a viewer without the capability, or a failure):
//           the seed of seed.js, kept in memory and saved to localStorage, per browser (on
//           iOS, a web app opened from the home screen has its own storage, apart from Safari).
//           When this visit cannot save at all (no storage: sandboxed frames, blocked site
//           data; or the browser refuses the first save) the demo works in memory until the
//           page closes, and says so. When a later write fails (storage full), save() reports
//           it and the backend undoes the change (discardUnsaved()) and answers with an error.
//           A state saved by a newer build of the demo, found at load or saved by another tab
//           while this page is open, is never written over: this page goes on in memory and
//           says so. Several tabs share the saved state: each save carries a stamp
//           '<rev>.<tab>' (at the start of tt.demo.state and then in tt.demo.rev), and a tab
//           reloads the state when the saved stamp is not the one it holds, or when tt.demo.rev
//           is missing.
//
// A device's own local data (from before sharing) seeds the shared data when it does not exist
// yet; otherwise it is kept aside (tt.demo.device) and can be uploaded from Ajustes.

import { codeKey, codeLoose, codeNorm, textNorm } from '../lib/normalize.js';
import { STATE_VERSION, createEmptyState, createSeedState, isSampleCatalogue, migrateState } from './seed.js';
import { SharedSync, fingerprint, openDb, plainState, sharedError, sharedFailureMessage } from './shared.js';

const STATE_KEY = 'tt.demo.state';
const REV_KEY = 'tt.demo.rev';
/** 'shared' while tt.demo.state mirrors the shared data; 'local' (or absent) for this device's own data. */
const ORIGIN_KEY = 'tt.demo.origin';
/** { savedAt, state }: this device's own data from before it joined the shared data. */
const DEVICE_KEY = 'tt.demo.device';
/** sessionStorage: a notice to show after the next reload. */
const NOTICE_KEY = 'tt.demo.notice';
/** Keys of the app itself that belong to the demo data (sessions): cleared on reset. */
const APP_SESSION_KEYS = ['tt.token', 'tt.adminToken', 'tt.operator'];
const START_TIMEOUT_MS = 10_000;
const NOTICE_DELAY_MS = 1200;
/** The stamp written at the very start of tt.demo.state (read without parsing the whole state). */
const STAMP_RE = /^\{"stamp":"([^"]{1,40})"/;
// Digits only, not ending in 0: a tab of the previous build reads tt.demo.rev as a number
// (Number('7.31415926') !== 7), so it still notices this tab's saves and reloads.
const TAB_ID = String(Math.floor(Math.random() * 1e8)).padStart(8, '0').replace(/0+$/, '') || '1';

export const STORAGE_FAILED_MESSAGE =
  'No se ha podido guardar en este dispositivo: el navegador no tiene sitio para los datos de la demostración.';

let state = null;
let stamp = null; // stamp of the saved state this page holds ('<rev>.<tab>'; an older build wrote '<rev>')
let memoryOnly = false; // nothing is saved: storage refuses every write, or it holds a newer build's data
let freshSample = false; // this visit created the sample data because the browser had none saved
let loadedOlder = false; // the last state read from localStorage was of an older version (migrated)
let loadedNewer = false; // the last state read from localStorage was of a newer version (left alone)
let reloadedWithoutRev = null; // stamp already reloaded while tt.demo.rev was missing (and could not be written back)
let sync = null; // SharedSync while the shared mode is on
let initPromise = null;
const remoteListeners = new Set();
const modeListeners = new Set();

function storageOf(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function readKey(key, kind = 'local') {
  try {
    return storageOf(kind)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeKey(key, value, kind = 'local') {
  try {
    const storage = storageOf(kind);
    if (!storage) return false;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch {
    return false; // unavailable or full: the state stays in memory
  }
}

/** Derived search columns of a tool (code_key, code_norm, code_loose, *_norm). */
export function withSearchKeys(tool) {
  tool.codeKey = codeKey(tool.code);
  tool.codeNorm = codeNorm(tool.code);
  tool.codeLoose = codeLoose(tool.code);
  tool.locationNorm = textNorm(tool.location);
  tool.descriptionNorm = textNorm(tool.description);
  return tool;
}

function hydrate(raw) {
  raw.tools.forEach(withSearchKeys);
  return raw;
}

function serialize(current) {
  const { stamp: _stamp, ...rest } = current;
  return {
    ...rest,
    tools: current.tools.map(({ id, code, location, description, active, createdAt, updatedAt }) => ({
      id,
      code,
      location,
      description,
      active,
      createdAt,
      updatedAt,
    })),
  };
}

function isValid(raw) {
  return Boolean(
    raw &&
      raw.version === STATE_VERSION &&
      ['tools', 'operators', 'checkouts', 'sessions', 'imports', 'picklist'].every((key) => Array.isArray(raw[key])) &&
      raw.seq &&
      typeof raw.adminPin === 'string',
  );
}

/** A saved state, migrated when it is of an older version (migrateState keeps every record). */
function parseState(text) {
  if (!text) return null;
  try {
    const raw = JSON.parse(text);
    if (raw && typeof raw === 'object') delete raw.stamp;
    if (Number.isInteger(raw?.version) && raw.version > STATE_VERSION) loadedNewer = true;
    const current = migrateState(raw);
    if (!isValid(current)) return null;
    loadedOlder = current !== raw;
    return current;
  } catch {
    return null;
  }
}

function loadStored() {
  loadedOlder = false;
  loadedNewer = false;
  const raw = parseState(readKey(STATE_KEY));
  return raw ? hydrate(raw) : null;
}

const revOf = (value) => Number.parseInt(value ?? '', 10) || 0;

/** The stamp at the start of tt.demo.state (read without parsing the whole state), or null. */
function headStamp() {
  return STAMP_RE.exec(readKey(STATE_KEY)?.slice(0, 64) ?? '')?.[1] ?? null;
}

/**
 * Stamp of the saved state: tt.demo.rev. When that key is missing, a new stamp is written for
 * the saved state ('<rev in tt.demo.state + 1>.<this tab>'; not the one in tt.demo.state, which a
 * tab of the previous build copies unchanged), so every tab reloads it once; when it does not
 * fit, the one in tt.demo.state. Null when neither exists.
 */
function storedStamp() {
  const quick = readKey(REV_KEY);
  if (quick) return quick;
  const found = headStamp();
  if (!found) return null;
  const renewed = `${revOf(found) + 1}.${TAB_ID}`;
  return writeKey(REV_KEY, renewed) ? renewed : found;
}

/**
 * Saves the state to localStorage; `origin` says whether it is a mirror of the shared data.
 * Returns false when the browser refused the write (the saved state is then the previous one).
 */
function persistLocal(origin) {
  if (!state || memoryOnly || !storageOf('local')) return true; // nowhere to save: memory only
  const next = `${Math.max(revOf(stamp), revOf(readKey(REV_KEY) ?? headStamp())) + 1}.${TAB_ID}`;
  // tt.demo.state first, then tt.demo.rev (the order of the previous build). Other tabs receive
  // the changes of localStorage key by key: one that got the new tt.demo.rev before the new
  // state would reload the old state under the new stamp and later write over this save.
  // A refused state leaves the previous one (nothing changed); a refused tt.demo.rev is removed
  // (removing never fails) so that the other tabs of this build reload ("missing" in db()).
  // Tabs of the previous build read a missing tt.demo.rev as 0 and do not reload: they see this
  // save at the next tt.demo.rev that is written.
  if (!writeKey(STATE_KEY, JSON.stringify({ stamp: next, ...serialize(state) }))) return false;
  stamp = next;
  if (!writeKey(REV_KEY, next)) {
    writeKey(REV_KEY, null);
    reloadedWithoutRev = next; // this tab already holds what it saved
  }
  writeKey(ORIGIN_KEY, origin);
  return true;
}

// ---------------------------------------------------------------------------
// Notices (toasts of the app)

function showNotice(message, delay = 0) {
  if (!message) return;
  setTimeout(() => {
    import('../js/ui.js')
      .then((ui) => ui.toast(message, { type: 'error', duration: 0 }))
      .catch(() => {
        // the app could not load its UI module: nothing else to show it with
      });
  }, delay);
}

function rememberNotice(message) {
  writeKey(NOTICE_KEY, message, 'session');
}

function showRememberedNotice() {
  const message = readKey(NOTICE_KEY, 'session');
  if (!message) return;
  writeKey(NOTICE_KEY, null, 'session');
  showNotice(message, NOTICE_DELAY_MS);
}

/** This visit works in memory only (see memoryOnly): `message` says why, once. */
function goMemoryOnly(message, delay = NOTICE_DELAY_MS) {
  if (memoryOnly) return;
  memoryOnly = true;
  showNotice(message, delay);
}

const NEWER_SAVED_MESSAGE =
  'Este navegador tiene guardados datos de una versión más reciente de la demostración. Recarga la página para usarlos; mientras tanto, esta página no guarda los cambios.';

function localNotice(err) {
  if (err?.code === 'newer_version') {
    return 'Hay una versión más reciente de la demostración abierta en otro dispositivo. Recarga esta página para usarla; mientras tanto, los cambios se guardan solo en este dispositivo.';
  }
  return `${sharedFailureMessage(err)} Desde ahora, los cambios se guardan solo en este dispositivo. Recarga la página para volver a compartirlos.`;
}

// ---------------------------------------------------------------------------
// Modes

/** 'shared' (data shared between devices) or 'local' (this device only). */
export function storeMode() {
  return sync ? 'shared' : 'local';
}

/** fn(mode) when the shared mode ends during the visit. Returns an unsubscribe function. */
export function onModeChange(fn) {
  modeListeners.add(fn);
  return () => modeListeners.delete(fn);
}

/** fn() when another device changed the shared data (the whole state may be different). */
export function onRemoteChange(fn) {
  remoteListeners.add(fn);
  return () => remoteListeners.delete(fn);
}

function emit(listeners, ...args) {
  for (const fn of [...listeners]) {
    try {
      fn(...args);
    } catch (err) {
      console.error(err);
    }
  }
}

/** The shared data failed: the demo goes on with the same state, saved on this device only. */
function goLocal(err) {
  if (!sync) return;
  sync = null;
  persistLocal('local');
  emit(modeListeners, 'local');
  showNotice(localNotice(err));
}

function connect(ns) {
  const candidate = new SharedSync(ns, {
    getState: () => state,
    setState(plain, { remote }) {
      if (sync !== candidate) return;
      state = hydrate(plain);
      persistLocal('shared');
      if (remote) emit(remoteListeners);
    },
    onFatal(err) {
      if (sync === candidate) goLocal(err);
    },
  });
  return candidate;
}

function withTimeout(promise, ms) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(sharedError('unavailable', 'timeout')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Keeps this device's own data aside (it can be uploaded later from Ajustes). */
function keepDeviceCopy(own) {
  writeKey(DEVICE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), state: serialize(own) }));
}

function readDeviceCopy() {
  const text = readKey(DEVICE_KEY);
  if (!text) return null;
  try {
    const copy = JSON.parse(text);
    const current = migrateState(copy?.state);
    return isValid(current) ? { ...copy, state: current } : null;
  } catch {
    return null;
  }
}

/**
 * Loads the state: shared when the viewer serves `db` (waits for it up to ~4 s, then for the
 * shared data), otherwise from this device. Call once before the API is used.
 */
export function initStore() {
  initPromise ??= (async () => {
    const local = loadStored();
    // Read with the state, before waiting for `db`: if another tab saves meanwhile, the first
    // db() sees a different stamp and reloads instead of writing over that save.
    const localStamp = storedStamp();
    const localWasOlder = loadedOlder;
    const localWasNewer = loadedNewer;
    const origin = readKey(ORIGIN_KEY);
    const ns = await openDb();
    if (ns) {
      const candidate = connect(ns);
      try {
        const result = await withTimeout(candidate.start({ localState: local ? serialize(local) : null }), START_TIMEOUT_MS);
        sync = candidate;
        state = hydrate(result.state);
        // This device's own data (not a mirror) that differs from the shared data: keep it aside.
        if (local && origin !== 'shared' && !result.seededFromLocal && fingerprint(local) !== fingerprint(state)) {
          keepDeviceCopy(local);
        }
        stamp = storedStamp();
        persistLocal('shared');
        showRememberedNotice();
        return;
      } catch (err) {
        candidate.stop();
        showNotice(localNotice(err), NOTICE_DELAY_MS);
      }
    }
    state = local;
    stamp = localStamp;
    if (!state && localWasNewer) {
      // Saved by a newer build (this page is an older copy): never written over.
      state = hydrate(createSeedState());
      goMemoryOnly(NEWER_SAVED_MESSAGE);
    } else if (!state && !storageOf('local')) {
      state = hydrate(createSeedState());
      freshSample = true;
      goMemoryOnly('Este navegador no deja guardar los datos de la demostración: funciona, pero los cambios se perderán al cerrar la página.');
    } else if (!state) {
      state = hydrate(createSeedState());
      freshSample = true;
      if (!save()) {
        goMemoryOnly(`${STORAGE_FAILED_MESSAGE} La demostración funciona, pero los cambios se perderán al cerrar la página.`);
      }
    } else if (localWasOlder) {
      save(); // writes the migrated state back at the current version
    }
    showRememberedNotice();
  })();
  return initPromise;
}

// ---------------------------------------------------------------------------
// State access (backend.js)

/** Current state (local mode: reloaded when another tab saved a different one). */
export function db() {
  if (sync) return state;
  if (state) {
    if (memoryOnly) return state;
    // Without tt.demo.rev, storedStamp() writes a new one (every tab then reloads once). When it
    // does not fit, the stamp comes from the start of tt.demo.state, which a tab of the previous
    // build copies unchanged from an older save: reload then too (always safe here: every change
    // is saved at once), but once per stamp, not on every call.
    const missing = readKey(REV_KEY) === null;
    const stored = storedStamp();
    if (stored && (stored !== stamp || (missing && stored !== reloadedWithoutRev))) {
      const fresh = loadStored();
      if (missing) reloadedWithoutRev = stored;
      if (fresh) {
        state = fresh;
        stamp = stored;
      } else if (loadedNewer) {
        // Another tab runs a newer build and saved its data: never written over from here.
        goMemoryOnly(NEWER_SAVED_MESSAGE, 0);
      }
    }
    return state;
  }
  state = loadStored();
  stamp = storedStamp();
  if (!state) {
    state = hydrate(createSeedState());
    save();
  }
  return state;
}

/**
 * Saves the state after a change (local mode; the shared mode writes when the change ends).
 * Returns false when the browser refused to store it: call discardUnsaved() and report it.
 */
export function save() {
  if (sync) return true;
  return persistLocal('local');
}

/** Local mode: drops the changes that could not be saved (back to the saved state). */
export function discardUnsaved() {
  if (sync || memoryOnly) return;
  const saved = loadStored();
  if (!saved) return;
  state = saved;
  stamp = storedStamp();
}

/** True when this visit created the sample data because the browser had none saved. */
export function createdSample() {
  return freshSample;
}

/** What the data holds now: { sample, tools, inUse, imports, history } (tools: active ones; inUse: open loans; history: loans ever made). */
export function dataSummary() {
  const current = db();
  return {
    sample: isSampleCatalogue(current),
    tools: current.tools.filter((tool) => tool.active === 1).length,
    inUse: current.checkouts.filter((c) => c.returnedAt === null).length,
    imports: current.imports.length,
    history: current.checkouts.length, // loans ever made (open or returned): the Historial
  };
}

/**
 * Starts a change of the state. Shared mode: waits for the lease and for the latest shared
 * data. Resolves end(), to call once the change is applied in memory: it saves the change
 * (the shared write goes on in the background, in order).
 */
export async function beginChange() {
  if (!sync) return async () => {};
  const current = sync;
  const end = await current.begin();
  return async () => {
    if (sync === current) persistLocal('shared');
    await end();
  };
}

/** State without tools, loans, lists or imports; operators, sessions and admin PIN stay. */
function emptiedState(current) {
  const base = createEmptyState();
  if (!current) return base;
  const kept = plainState(current);
  return {
    ...base,
    adminPin: kept.adminPin,
    seq: { ...base.seq, operator: kept.seq.operator },
    operators: kept.operators,
    sessions: kept.sessions,
  };
}

/**
 * Discards the data: new sample data and no sessions, or (empty) no tools, loans, lists or
 * imports. Shared mode: on every device. Resolves false when the shared data could not be
 * changed (the change then applies on this device only).
 */
export async function resetData({ empty = false } = {}) {
  const fresh = empty ? emptiedState(db()) : createSeedState();
  if (!empty) for (const key of APP_SESSION_KEYS) writeKey(key, null);
  let done = true;
  if (sync) {
    done = await sync.replaceAll(fresh);
    if (done) return true;
    // The shared mode ended (goLocal): apply it here and explain after the reload.
    rememberNotice(
      `No se ha podido ${empty ? 'vaciar el catálogo' : 'restablecer la demostración'} en todos tus dispositivos. ${sharedFailureMessage(null)} Inténtalo de nuevo.`,
    );
  }
  state = hydrate(fresh);
  if (!save()) {
    rememberNotice(`${STORAGE_FAILED_MESSAGE} No se ha podido ${empty ? 'vaciar el catálogo' : 'restablecer la demostración'}.`);
    return false;
  }
  return done;
}

/** Summary of the data this device had before sharing (shared mode), or null. */
export function deviceCopyInfo() {
  if (!sync) return null;
  const copy = readDeviceCopy();
  if (!copy) return null;
  const { operators, tools, checkouts } = copy.state;
  return {
    savedAt: copy.savedAt ?? null,
    operators: operators.filter((op) => op.active === 1).length,
    tools: tools.filter((tool) => tool.active === 1).length,
    inUse: checkouts.filter((c) => c.returnedAt === null).length,
  };
}

/** Replaces the shared data with this device's own copy. Resolves true when done. */
export async function uploadDeviceCopy() {
  const copy = readDeviceCopy();
  if (!copy || !sync) return false;
  const next = plainState(copy.state);
  // This device's admin session stays valid (the upload is made from Ajustes).
  const adminToken = readKey('tt.adminToken');
  const session = db().sessions.find((s) => s.kind === 'admin' && s.token === adminToken);
  if (session && !next.sessions.some((s) => s.token === adminToken)) next.sessions.push({ ...session });
  if (!(await sync.replaceAll(next))) return false;
  writeKey(DEVICE_KEY, null);
  return true;
}
