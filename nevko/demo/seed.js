// Initial data of the demonstration: the sample catalogue (samples/utillaje-ejemplo.pdf,
// generated into seed-data.js by scripts/build-demo.js), eight operators, tools in use,
// two weeks of history and a few tools marked to be taken (pick lists). Times are relative to the moment the demo is (re)seeded:
// the open loans and the pick lists fall in the last working shift (sceneTime()), so a demo
// seeded at night or at the weekend never shows tools taken at 03:21. Everything else is
// deterministic, so every reset looks the same.

import { SEED_TOOLS } from './seed-data.js';

// Version of the saved state (localStorage and the shared `db` documents):
//   1: tools, operators, loans, sessions, imports.   2: pick lists (picklist).
// Several units of one code (2026-09) need no change of the state: they are just tools.
// A saved state of an OLDER version is migrated in place (migrateState: every record is kept,
// it is never replaced by the sample data). A NEWER one (saved by a later build of the demo) is
// never written over: store.js goes on in memory and says so (with the sample data when it is
// found at load, with what the page had when another tab saves it later), and shared.js refuses
// newer shared data (sharedError 'newer_version'), so that page keeps to this device's data.
export const STATE_VERSION = 2;
export const ADMIN_PIN = '2468';

const MINUTE = 60_000;

/** Name of the sample catalogue's own import (the first entry of the import history). */
export const SAMPLE_FILENAME = 'utillaje-ejemplo.pdf';

/** Working shift of the sample workshop, Monday to Friday: [hours, minutes]. */
const SHIFT_START = [6, 30];
const SHIFT_END = [15, 0];
/** Minutes of the current shift needed to show it (earlier, the scene is the previous shift). */
const MIN_SCENE_MINUTES = 60;
/** Earliest time of the scene's own shift that a loan of the scene may take (06:35). */
const SCENE_MARGIN_MINUTES = 5;

/** [name, PIN or null] — ids follow this order. */
const OPERATORS = [
  ['Ana López', null],
  ['Juan Pérez', '1234'],
  ['Carlos Martín', null],
  ['Lucía Fernández', null],
  ['Miguel Ángel Ruiz', null],
  ['Sergio Gómez', null],
  ['Elena Navarro', null],
  ['Javier Torres', null],
];

/**
 * Open loans of the scene's shift: [operator, tool code, minutes before the scene time]. When
 * less of the shift has gone by than the longest of them, they are compressed into it.
 */
const IN_USE = [
  ['Juan Pérez', 'LLV-043', 4 * 60 + 10],
  ['Juan Pérez', 'GAL-H7-041', 2 * 60 + 50],
  ['Juan Pérez', 'M-8756', 47],
  ['Carlos Martín', 'PLT 315-B', 5 * 60 + 5],
  ['Carlos Martín', 'UE-2037', 3 * 60 + 40],
  ['Carlos Martín', 'SOP-24', 95],
  ['Lucía Fernández', 'CAL-148', 5 * 60 + 15],
  ['Lucía Fernández', 'EXT/113', 12],
];

/**
 * The one loan of more than 24 hours: taken on the working day before the scene's, this many
 * minutes earlier in the day than the scene time (never before 06:35).
 */
const OLD_LOAN = ['Juan Pérez', 'UT-0047', 65];

/** Pick lists: [operator, tool code, minutes before the scene time]. Free tools; Ana's are in two zones. */
const PICKS = [
  ['Ana López', 'CAL-071', 26],
  ['Ana López', 'UT-1068', 25],
  ['Ana López', 'GAL-H7-069', 24],
  ['Juan Pérez', 'PLT 104-B', 52],
];

/** Tools that appear often in the history (the rest of the catalogue is picked at random). */
const FREQUENT = ['CAL-009', 'CAL-061', 'GAL-H7-041', 'UT-0047', 'LLV-002', 'M-8034', 'PLT 104-B', 'UE-1122', 'SOP-02', 'EXT/011'];

const HISTORY_TARGET = 60;

/** Small deterministic PRNG (mulberry32). */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Local date at hh:mm, `daysAgo` calendar days before `now`. */
function localTime(now, daysAgo, hours, minutes) {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hours, minutes, 0, 0);
  return d.getTime();
}

const iso = (ms) => new Date(ms).toISOString();

const isWorkday = (ms) => ![0, 6].includes(new Date(ms).getDay());
const shiftStart = (ms) => localTime(ms, 0, ...SHIFT_START);
const shiftEnd = (ms) => localTime(ms, 0, ...SHIFT_END);

/** End of the last shift that finished before `ms` (15:00 of the previous working day or earlier). */
function lastShiftEnd(ms) {
  for (let daysAgo = 0; ; daysAgo++) {
    const end = localTime(ms, daysAgo, ...SHIFT_END);
    if (end < ms && isWorkday(end)) return end;
  }
}

/** Same clock time on the working day before the one of `ms`. */
function previousWorkday(ms) {
  for (let daysAgo = 1; ; daysAgo++) {
    const d = new Date(ms);
    d.setDate(d.getDate() - daysAgo);
    if (isWorkday(d.getTime())) return d.getTime();
  }
}

/**
 * Time the open loans and pick lists of the sample are placed before: `now` during a shift
 * (Monday to Friday, 06:30-15:00) that began at least an hour ago, otherwise the end of the
 * last shift before it.
 * @param {number} now ms
 */
export function sceneTime(now) {
  if (isWorkday(now) && now >= shiftStart(now) + MIN_SCENE_MINUTES * MINUTE && now <= shiftEnd(now)) return now;
  return lastShiftEnd(now);
}

/**
 * True while the catalogue is still the sample one: its only import is the sample's own, dated
 * before the seeding. Emptying the catalogue or importing a file ends it.
 */
export function isSampleCatalogue(state) {
  const imports = Array.isArray(state?.imports) ? state.imports : [];
  return (
    imports.length === 1 &&
    imports[0]?.filename === SAMPLE_FILENAME &&
    typeof state.seededAt === 'string' &&
    String(imports[0].createdAt) < state.seededAt
  );
}

/**
 * Builds a fresh demo state.
 * @param {number} [now] reference time (ms)
 */
export function createSeedState(now = Date.now()) {
  const rnd = random(20260927);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const createdAt = iso(localTime(now, 35, 8, 12));

  const tools = SEED_TOOLS.map(([code, location, description], index) => ({
    id: index + 1,
    code,
    location,
    description,
    active: 1,
    createdAt,
    updatedAt: createdAt,
  }));
  const toolByCode = new Map(tools.map((tool) => [tool.code, tool]));

  const operators = OPERATORS.map(([name, pin], index) => ({
    id: index + 1,
    name,
    pin,
    active: 1,
    createdAt,
  }));
  const operatorByName = new Map(operators.map((op) => [op.name, op]));

  // Busy periods per tool, so that one tool never has two loans at the same time.
  const busy = new Map();
  const isFree = (toolId, from, to) => !(busy.get(toolId) ?? []).some(([a, b]) => from < b && to > a);
  const markBusy = (toolId, from, to) => busy.set(toolId, [...(busy.get(toolId) ?? []), [from, to]]);

  const rows = []; // { toolId, operatorId, takenAt, returnedAt, returnType, closedBy } in ms

  // Open loans: the scene's shift, plus one from the working day before.
  const scene = sceneTime(now);
  const longest = Math.max(...IN_USE.map(([, , minutes]) => minutes));
  const room = (scene - shiftStart(scene)) / MINUTE - SCENE_MARGIN_MINUTES;
  const scale = Math.min(1, room / longest);
  const [oldName, oldCode, oldEarlier] = OLD_LOAN;
  const oldDay = previousWorkday(scene);
  const oldTakenAt = Math.max(oldDay - oldEarlier * MINUTE, shiftStart(oldDay) + SCENE_MARGIN_MINUTES * MINUTE);
  const loans = [
    [oldName, oldCode, oldTakenAt],
    ...IN_USE.map(([name, code, minutes]) => [name, code, scene - Math.round(minutes * scale) * MINUTE]),
  ];
  for (const [name, code, takenAt] of loans) {
    const tool = toolByCode.get(code);
    const operator = operatorByName.get(name);
    if (!tool || !operator) continue;
    markBusy(tool.id, takenAt, Infinity);
    rows.push({ toolId: tool.id, operatorId: operator.id, takenAt, returnedAt: null, returnType: null, closedBy: null });
  }

  // History: working days from two days before the scene backwards.
  const frequent = FREQUENT.map((code) => toolByCode.get(code)).filter(Boolean);
  const regulars = operators.slice(0, 6);
  let history = 0;
  for (let daysAgo = 2; daysAgo < 30 && history < HISTORY_TARGET; daysAgo++) {
    const weekday = new Date(localTime(scene, daysAgo, 12, 0)).getDay();
    if (weekday === 0 || weekday === 6) continue;
    const loans = 4 + Math.floor(rnd() * 4);
    for (let n = 0; n < loans && history < HISTORY_TARGET; n++) {
      const operator = rnd() < 0.8 ? pick(regulars) : pick(operators);
      const start = localTime(scene, daysAgo, ...SHIFT_START) + Math.floor(rnd() * 8.5 * 60) * MINUTE;
      const kind = rnd();
      let placed = false;
      for (let attempt = 0; attempt < 8 && !placed; attempt++) {
        const tool = rnd() < 0.45 ? pick(frequent) : pick(tools);
        if (kind < 0.12) {
          // Handed over to another operator ("Me lo ha pasado"), who then puts it away.
          const other = pick(regulars.filter((op) => op.id !== operator.id));
          const handover = start + (30 + Math.floor(rnd() * 90)) * MINUTE;
          const end = handover + (20 + Math.floor(rnd() * 150)) * MINUTE;
          if (!isFree(tool.id, start, end)) continue;
          markBusy(tool.id, start, end);
          rows.push({ toolId: tool.id, operatorId: operator.id, takenAt: start, returnedAt: handover, returnType: 'transferred', closedBy: other.id });
          rows.push({ toolId: tool.id, operatorId: other.id, takenAt: handover, returnedAt: end, returnType: 'returned', closedBy: other.id });
          history += 2;
        } else if (kind < 0.18) {
          // Forgotten and marked as put away by the administration the next morning.
          const end = localTime(scene, daysAgo - 1, 7, 5) + Math.floor(rnd() * 40) * MINUTE;
          if (!isFree(tool.id, start, end)) continue;
          markBusy(tool.id, start, end);
          rows.push({ toolId: tool.id, operatorId: operator.id, takenAt: start, returnedAt: end, returnType: 'forced', closedBy: null });
          history += 1;
        } else {
          const end = Math.min(start + (15 + Math.floor(rnd() * 300)) * MINUTE, localTime(scene, daysAgo, 18, 40));
          if (!isFree(tool.id, start, end)) continue;
          markBusy(tool.id, start, end);
          rows.push({ toolId: tool.id, operatorId: operator.id, takenAt: start, returnedAt: end, returnType: 'returned', closedBy: operator.id });
          history += 1;
        }
        placed = true;
      }
    }
  }

  rows.sort((a, b) => a.takenAt - b.takenAt || a.toolId - b.toolId);
  const checkouts = rows.map((row, index) => ({
    id: index + 1,
    toolId: row.toolId,
    operatorId: row.operatorId,
    takenAt: iso(row.takenAt),
    returnedAt: row.returnedAt === null ? null : iso(row.returnedAt),
    returnType: row.returnType,
    closedBy: row.closedBy,
  }));

  const picklist = [];
  for (const [name, code, minutesAgo] of PICKS) {
    const tool = toolByCode.get(code);
    const operator = operatorByName.get(name);
    if (!tool || !operator || !isFree(tool.id, scene, Infinity)) continue; // only tools nobody holds
    picklist.push({ operatorId: operator.id, toolId: tool.id, addedAt: iso(scene - Math.round(minutesAgo * scale) * MINUTE) });
  }

  const imports = [
    {
      id: 1,
      filename: SAMPLE_FILENAME,
      mode: 'merge',
      createdAt,
      inserted: tools.length,
      updated: 0,
      unchanged: 0,
      deactivated: 0,
      reactivated: 0,
    },
  ];

  return {
    version: STATE_VERSION,
    seededAt: iso(now),
    adminPin: ADMIN_PIN,
    seq: { tool: tools.length, operator: operators.length, checkout: checkouts.length, import: imports.length },
    tools,
    operators,
    checkouts,
    sessions: [],
    imports,
    picklist,
  };
}

/**
 * Builds a demo state without tools, loans, lists or imports (the sample operators stay),
 * for trying a real catalogue.
 * @param {number} [now] reference time (ms)
 */
export function createEmptyState(now = Date.now()) {
  const seed = createSeedState(now);
  return {
    ...seed,
    seq: { ...seed.seq, tool: 0, checkout: 0, import: 0 },
    tools: [],
    checkouts: [],
    imports: [],
    picklist: [],
  };
}


// Steps of migrateState(): MIGRATIONS[v] turns a state of version v into version v + 1 (in place).
const MIGRATIONS = {
  1: (state) => {
    state.picklist = Array.isArray(state.picklist) ? state.picklist : [];
  },
};

/**
 * Brings a saved state of an older version up to STATE_VERSION, keeping every record (a copy:
 * the input is not changed). Returns the state (the same object when it is already current),
 * or null when it is not a demo state or belongs to a newer version.
 */
export function migrateState(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.version)) return null;
  if (raw.version === STATE_VERSION) return raw;
  if (raw.version > STATE_VERSION || raw.version < 1) return null;
  const state = { ...raw };
  for (let version = raw.version; version < STATE_VERSION; version++) {
    MIGRATIONS[version]?.(state);
    state.version = version + 1;
  }
  return state;
}
