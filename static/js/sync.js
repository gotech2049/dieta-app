// Synchronizacja przez prywatne repozytorium GitHub: przepisy, plan, lista zakupów, historia i pomiary.
// Tutaj jest wspólny przebieg i część planera. Część pomiarów (measurementsSync) jest w measurements.js.
// Dane wędrują tylko między tym urządzeniem a api.github.com (pilnuje tego też CSP stron).
// Klucz dostępu leży w localStorage pod własną nazwą, więc nie trafia do kopii danych ani do repozytorium.
// Scalanie jest trójstronne: „base” to stan z ostatniej synchronizacji, więc wiadomo, kto co zmienił.

const SYNC_CONFIG_KEY = 'dieta_sync_config_v1'; // { repo, token }
const SYNC_STATE_KEY = 'dieta_sync_state_v1'; // { lastSync, files: { nazwa: { sha, hash, base } } }
const SYNC_FORMAT = 'dieta-synchronizacja';
const SYNC_VERSION = 1;
const SYNC_API = 'https://api.github.com/repos/';
const SYNC_RECIPES_FILE = 'przepisy.json';
const SYNC_PLAN_FILE = 'plan.json';
const SYNC_HISTORY_FILE = 'historia.json';
const SYNC_MASS_LOSS = 10;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

class SyncError extends Error {
  constructor(message, { stop = false } = {}) {
    super(message);
    this.stop = stop; // true = ponawianie nic nie da, potrzebne działanie użytkownika
  }
}

// ---------- Porównywanie i scalanie (bez DOM) ----------

function isMap(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item === undefined ? null : item)).join(',')}]`;
  if (isMap(value)) return `{${Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

function sameJson(a, b) {
  return a === b || (a !== undefined && b !== undefined && stableJson(a) === stableJson(b));
}

function syncHash(value) {
  const text = stableJson(value);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

// Dane z sieci: tylko znane pola i typy.
function cleanSyncRecipe(recipe) {
  const text = value => (typeof value === 'string' ? value : '');
  const name = text(recipe?.name).trim();
  if (!name) return null;
  const number = value => (Number.isFinite(value) && value >= 0 ? value : 0);
  const list = value => (Array.isArray(value) ? value.filter(isMap) : []);
  return {
    name,
    type: text(recipe.type),
    calories: number(recipe.calories),
    ...Object.fromEntries(['protein', 'fat', 'carbs'].filter(field => recipe[field] !== undefined).map(field => [field, number(recipe[field])])),
    description: text(recipe.description),
    ingredients: list(recipe.ingredients).filter(item => text(item.name)).map(item => ({ name: item.name, amount: text(item.amount) })),
    replacements: list(recipe.replacements).map(item => ({ ingredient: text(item.ingredient), options: (Array.isArray(item.options) ? item.options : []).filter(option => typeof option === 'string') })),
    ...Object.fromEntries(['createdAt', 'updatedAt'].filter(field => text(recipe[field])).map(field => [field, recipe[field]]))
  };
}

function recipesToMap(recipes) {
  const map = {};
  (Array.isArray(recipes) ? recipes : []).forEach(recipe => {
    const clean = cleanSyncRecipe(recipe);
    const key = clean && normalizeRecipeName(clean.name);
    if (key && !UNSAFE_KEYS.has(key) && !Object.hasOwn(map, key)) map[key] = clean;
  });
  return map;
}

// Treść przepisu bez dat: sama zmiana daty nie jest konfliktem.
function recipeHash(recipe) {
  const { createdAt, updatedAt, ...content } = recipe;
  return syncHash(content);
}

function recipesBase(map) {
  return Object.fromEntries(Object.entries(map).map(([key, recipe]) => [key, recipeHash(recipe)]));
}

// Trójstronne scalanie wpisów { klucz: wpis }. hash - treść wpisu, label - opis w pytaniu, isNewer - przy tej samej treści.
function mergeEntryMaps(base, local, remote, conflicts, choice, { hash, label, isNewer = () => false }) {
  const merged = {};
  new Set([...Object.keys(local), ...Object.keys(remote)]).forEach(key => {
    const mine = local[key];
    const theirs = remote[key];
    const known = base?.[key];
    let result;
    if (mine && theirs) {
      const myHash = hash(mine);
      const theirHash = hash(theirs);
      if (myHash === theirHash) result = isNewer(mine, theirs) ? mine : theirs;
      else if (myHash === known) result = theirs;
      else if (theirHash === known) result = mine;
      else {
        conflicts.push(label(mine, key));
        result = choice === 'remote' ? theirs : mine;
      }
    } else {
      // Brak po jednej stronie: usunięty (gdy druga strona go nie zmieniała) albo nowy.
      const only = mine || theirs;
      result = known && hash(only) === known ? null : only;
    }
    if (result) merged[key] = result;
  });
  return merged;
}

function mergeRecipeMaps(base, local, remote, conflicts, choice) {
  return mergeEntryMaps(base, local, remote, conflicts, choice, {
    hash: recipeHash,
    label: recipe => `Przepis „${recipe.name}”`,
    isNewer: (mine, theirs) => recipeTime(mine, 'updatedAt') > recipeTime(theirs, 'updatedAt')
  });
}

// Plan: { weeks: { id: { savedAt, days: { dzień: { posiłek: { name, portion, eaten, skipped, swaps } } }, bought, extras: { dzień: { id: { name, calories, protein, fat, carbs, portion, meal, eaten } } } } }, substitutes }.
function cleanSyncPlan(plan) {
  const nutrition = value => (Array.isArray(value) && value.length === 4 && value.every(item => Number.isFinite(item) && item >= 0) ? value : null);
  const entries = value => (isMap(value) ? Object.entries(value).filter(([key]) => !UNSAFE_KEYS.has(key)) : []);
  const clean = { weeks: {}, substitutes: {} };
  entries(plan?.weeks).forEach(([id, week]) => {
    if (!/^\d{4}-W\d{2}$/.test(id)) return;
    const days = {};
    DAYS.forEach(day => MEAL_TYPES.forEach(meal => {
      const slot = week?.days?.[day]?.[meal];
      if (!slot || typeof slot.name !== 'string' || !slot.name) return;
      const swaps = Object.fromEntries(entries(slot.swaps).filter(([, swap]) => typeof swap?.name === 'string').map(([key, swap]) => [key, { name: swap.name, nutrition: nutrition(swap.nutrition) }]));
      const portion = normalizePortion(slot.portion ?? 1);
      days[day] ||= {};
      days[day][meal] = {
        name: slot.name,
        ...(portion !== 1 ? { portion } : {}),
        ...(slot.eaten === true ? { eaten: true } : slot.skipped === true ? { skipped: true } : {}),
        ...(Object.keys(swaps).length ? { swaps } : {})
      };
    }));
    const bought = Object.fromEntries(entries(week?.bought)
      .map(([key, mark]) => [key, isMap(mark) ? Object.fromEntries(entries(mark).filter(([, amount]) => Number.isFinite(amount))) : mark])
      .filter(([, mark]) => mark === true || isMap(mark)));
    const extras = Object.fromEntries(DAYS.map(day => [day, Object.fromEntries(entries(week?.extras?.[day])
      .filter(([key, extra]) => /^\w{1,40}$/.test(key) && typeof extra?.name === 'string' && extra.name.trim())
      .map(([key, extra]) => {
        const portion = normalizePortion(extra.portion ?? 1);
        return [key, {
          name: extra.name.trim().slice(0, 100),
          ...Object.fromEntries(['calories', ...MACRO_FIELDS].filter(field => Number.isFinite(extra[field]) && extra[field] >= 0).map(field => [field, extra[field]])),
          ...(portion !== 1 ? { portion } : {}),
          ...(MEAL_TYPES.includes(extra.meal) ? { meal: extra.meal } : {}),
          ...(extra.eaten === false ? { eaten: false } : {})
        }];
      }))])
      .filter(([, list]) => Object.keys(list).length));
    const hasExtras = Object.keys(extras).length > 0;
    if (!Object.keys(days).length && !Object.keys(bought).length && !hasExtras) return;
    clean.weeks[id] = { savedAt: typeof week.savedAt === 'string' ? week.savedAt : '', days, bought, ...(hasExtras ? { extras } : {}) };
  });
  entries(plan?.substitutes).forEach(([key, list]) => {
    const items = (Array.isArray(list) ? list : []).filter(item => typeof item?.name === 'string').map(item => ({ name: item.name, nutrition: nutrition(item.nutrition) }));
    if (items.length) clean.substitutes[key] = items;
  });
  return clean;
}

function mergePlanNode(base, local, remote, path, conflicts, choice) {
  if (sameJson(local, remote)) return local;
  if (path[2] === 'savedAt') return [local, remote].filter(Boolean).sort().pop();
  if (sameJson(local, base)) return remote;
  if (sameJson(remote, base)) return local;
  const isSlot = path[2] === 'days' && path.length === 5;
  const isSwap = path[5] === 'swaps' && path.length === 7;
  const isMark = path[2] === 'bought' && path.length === 4;
  if (isMark) return local ?? remote; // lepiej zostawić „kupione” niż pytać
  if (path[0] === 'substitutes' && path.length === 2) {
    return [...(local || []), ...(remote || []).filter(item => !(local || []).some(mine => mine.name === item.name))];
  }
  const canDescend = [local, remote].every(value => value === undefined || isMap(value)) && !isSwap && !(isSlot && local?.name !== remote?.name);
  if (canDescend) {
    const merged = {};
    new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]).forEach(key => {
      const value = mergePlanNode(base?.[key], local?.[key], remote?.[key], [...path, key], conflicts, choice);
      if (value !== undefined) merged[key] = value;
    });
    return merged;
  }
  if (path[2] === 'extras') return local; // to samo jedzenie poprawione w dwóch miejscach: bez pytania
  const [, week, , day, meal] = path;
  const label = `${day}, ${MEAL_LABELS[meal] || meal}, ${dietWeekName(weekMetadataFromId(week).startDate, 'tydzień')}`;
  if (!conflicts.includes(label)) conflicts.push(label);
  return choice === 'remote' ? remote : local;
}

function mergePlans(base, local, remote, conflicts, choice) {
  return cleanSyncPlan(mergePlanNode(base || undefined, local, remote, [], conflicts, choice));
}

// Data zapisu nie jest treścią planu. Bez tego urządzenia odsyłałyby sobie plan w kółko.
function planContent(plan) {
  return { ...plan, weeks: Object.fromEntries(Object.entries(plan.weeks).map(([id, { savedAt, ...week }]) => [id, week])) };
}

function planWithoutPastWeeks(plan, currentWeekId) {
  return plan && { ...plan, weeks: Object.fromEntries(Object.entries(plan.weeks).filter(([id]) => id >= currentWeekId)) };
}

function weekMetadataFromId(id) {
  const [year, week] = id.split('-W').map(Number);
  const fourth = new Date(year, 0, 4); // 4 stycznia jest zawsze w 1. tygodniu
  return getCurrentWeekMetadata(new Date(year, 0, 4 - ((fourth.getDay() + 6) % 7) + (week - 1) * 7));
}

// Tydzień z planu w postaci, w jakiej trzyma go planer (szkic albo wpis w historii).
function weekToDraft(id, week, recipeMap) {
  const { week: number, year, startDate, endDate } = weekMetadataFromId(id);
  const draft = { weekId: id, week: number, year, startDate, endDate, savedAt: week.savedAt || new Date(0).toISOString(), meals: {}, portions: {}, swaps: {}, eaten: {} };
  Object.entries(week.days).forEach(([day, meals]) => Object.entries(meals).forEach(([meal, slot]) => {
    const put = (target, value) => { target[day] = { ...target[day], [meal]: value }; };
    put(draft.meals, recipeMap[normalizeRecipeName(slot.name)] || { name: slot.name });
    if (slot.portion) put(draft.portions, slot.portion);
    if (slot.swaps) put(draft.swaps, slot.swaps);
    if (slot.eaten) put(draft.eaten, true);
    if (slot.skipped) put(draft.skipped ||= {}, true);
  }));
  if (week.extras) draft.extras = week.extras;
  return draft;
}

function draftToWeek(draft, bought) {
  const days = {};
  Object.entries(draft?.meals || {}).forEach(([day, meals]) => Object.entries(meals || {}).forEach(([meal, recipe]) => {
    if (!recipe?.name) return;
    days[day] = { ...days[day], [meal]: { name: recipe.name, portion: draft.portions?.[day]?.[meal], eaten: draft.eaten?.[day]?.[meal], skipped: draft.skipped?.[day]?.[meal], swaps: draft.swaps?.[day]?.[meal] } };
  }));
  return { savedAt: draft?.savedAt, days, bought: bought || {}, extras: draft?.extras };
}

// Historia { id tygodnia: wpis }. Pomiary z dawnego planera zostają na urządzeniu.
function cleanSyncHistory(list) {
  const map = {};
  (Array.isArray(list) ? list : []).forEach(item => {
    if (!/^\d{4}-W\d{2}$/.test(item?.weekId || '')) return;
    const meta = weekMetadataFromId(item.weekId);
    const slots = cleanSyncPlan({ weeks: { [item.weekId]: draftToWeek(item) } }).weeks[item.weekId];
    const recipes = recipesToMap(Object.values(item.meals || {}).flatMap(day => Object.values(day || {})));
    const entry = slots ? weekToDraft(item.weekId, slots, recipes) : { ...weekToDraft(item.weekId, { days: {} }, {}), savedAt: String(item.savedAt || '') };
    map[item.weekId] = { ...entry, week: meta.week, year: meta.year };
  });
  return map;
}

// Suma obu stron. Ten sam tydzień: wygrywa później zmieniany.
function mergeHistories(...histories) {
  const merged = {};
  histories.forEach(history => Object.entries(history || {}).forEach(([id, entry]) => {
    if (!merged[id] || String(entry.savedAt) > String(merged[id].savedAt)) merged[id] = entry;
  }));
  return merged;
}

// ---------- Odczyt i zapis danych planera ----------

function readLocalSync() {
  const bought = key => {
    const stored = readJsonObject(key);
    return { id: stored.weekId, items: isMap(stored.items) ? stored.items : {} };
  };
  const weeks = {};
  [[WEEKLY_DRAFT_KEY, SHOPPING_CHECKED_KEY], [NEXT_DRAFT_KEY, NEXT_SHOPPING_CHECKED_KEY]].forEach(([draftKey, boughtKey]) => {
    const draft = readWeeklyDraft(draftKey);
    const marks = bought(boughtKey);
    if (draft?.weekId) weeks[draft.weekId] = draftToWeek(draft, marks.id === draft.weekId ? marks.items : {});
  });
  return {
    [SYNC_RECIPES_FILE]: recipesToMap(readRecipes()),
    [SYNC_PLAN_FILE]: cleanSyncPlan({ weeks, substitutes: readJsonObject(CUSTOM_SUBSTITUTES_KEY) }),
    [SYNC_HISTORY_FILE]: cleanSyncHistory(readWeeklyArchives())
  };
}

function writeLocalSync(data, local) {
  const recipeMap = data[SYNC_RECIPES_FILE];
  const put = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  if (!sameJson(recipeMap, local[SYNC_RECIPES_FILE])) {
    saveRecipes(Object.values(recipeMap).sort((a, b) => recipeTime(b, 'createdAt') - recipeTime(a, 'createdAt')));
    // Plik recipes-index.js na komputerze nie ma przywracać przepisów usuniętych na innym urządzeniu.
    Object.entries(local[SYNC_RECIPES_FILE]).forEach(([key, recipe]) => { if (!recipeMap[key]) markRecipeDeleted(recipe.name); });
    Object.values(recipeMap).forEach(recipe => { if (isRecipeDeleted(recipe)) unmarkRecipeDeleted(recipe.name); });
  }

  const plan = data[SYNC_PLAN_FILE];
  if (!sameJson(planContent(plan), planContent(local[SYNC_PLAN_FILE])) || !sameJson(recipeMap, local[SYNC_RECIPES_FILE])) {
    const monday = getCurrentWeekMonday();
    const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
    [
      [getCurrentWeekMetadata(monday).id, WEEKLY_DRAFT_KEY, PORTIONS_KEY, SWAPS_KEY, SHOPPING_CHECKED_KEY],
      [getCurrentWeekMetadata(nextMonday).id, NEXT_DRAFT_KEY, NEXT_PORTIONS_KEY, NEXT_SWAPS_KEY, NEXT_SHOPPING_CHECKED_KEY]
    ].forEach(([id, draftKey, portionsKey, swapsKey, boughtKey]) => {
      const draft = weekToDraft(id, plan.weeks[id] || { days: {} }, recipeMap);
      put(draftKey, draft);
      put(portionsKey, draft.portions);
      put(swapsKey, draft.swaps);
      put(boughtKey, { weekId: id, items: plan.weeks[id]?.bought || {} });
      if (draftKey === WEEKLY_DRAFT_KEY) {
        put(MEAL_EATEN_KEY, draft.eaten);
        put(DAY_CHANGES_KEY, { skipped: draft.skipped || {}, extras: draft.extras || {} });
      }
    });
    put(CUSTOM_SUBSTITUTES_KEY, plan.substitutes);
  }

  if (!sameJson(data[SYNC_HISTORY_FILE], local[SYNC_HISTORY_FILE])) {
    const known = new Map(readWeeklyArchives().map(item => [item.weekId, item]));
    saveWeeklyArchives(Object.values(data[SYNC_HISTORY_FILE]).map(entry => {
      const { weightEntries = [], circumferenceEntries = [], dayNotes = {}, archivedAt = entry.savedAt } = known.get(entry.weekId) || {};
      return { ...entry, weightEntries, circumferenceEntries, dayNotes, archivedAt };
    }).sort((a, b) => b.startDate.localeCompare(a.startDate)));
  }
}

// Kolejność wysyłania: najpierw przepisy, bo plan się do nich odwołuje.
const PLANNER_KINDS = {
  [SYNC_RECIPES_FILE]: { pack: map => Object.values(map).sort((a, b) => a.name.localeCompare(b.name, 'pl')), unpack: recipesToMap, hash: syncHash, base: recipesBase, isValid: Array.isArray },
  [SYNC_PLAN_FILE]: { pack: plan => plan, unpack: cleanSyncPlan, hash: plan => syncHash(planContent(plan)), base: plan => plan, isValid: isMap },
  [SYNC_HISTORY_FILE]: { pack: map => Object.values(map).sort((a, b) => a.weekId.localeCompare(b.weekId)), unpack: cleanSyncHistory, hash: syncHash, base: () => null, isValid: Array.isArray }
};

function packSyncFile(file, data) {
  return `${JSON.stringify({ format: SYNC_FORMAT, version: SYNC_VERSION, data: syncProfile.kinds[file].pack(data) }, null, 1)}\n`;
}

function unpackSyncFile(file, text) {
  let content;
  try {
    content = JSON.parse(text);
  } catch {
    throw new SyncError(`Plik ${file} na GitHubie jest uszkodzony. Dane na tym urządzeniu są bez zmian.`, { stop: true });
  }
  if (content?.format !== SYNC_FORMAT || !syncProfile.kinds[file].isValid(content.data)) throw new SyncError(`Plik ${file} na GitHubie ma nieznaną zawartość. Dane na tym urządzeniu są bez zmian.`, { stop: true });
  if (!(content.version <= SYNC_VERSION)) throw new SyncError('Dane zapisała nowsza wersja aplikacji. Odśwież stronę.', { stop: true });
  return syncProfile.kinds[file].unpack(content.data);
}

// ---------- Połączenie z GitHubem ----------

function readSyncConfig() {
  try {
    const config = JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || 'null');
    return config && isSyncRepo(config.repo) && typeof config.token === 'string' ? config : null;
  } catch {
    return null;
  }
}

function readSyncState() {
  try {
    const state = JSON.parse(localStorage.getItem(SYNC_STATE_KEY) || 'null');
    return isMap(state?.files) ? state : { files: {} };
  } catch {
    return { files: {} };
  }
}

function isSyncRepo(repo) {
  return typeof repo === 'string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo) && !/\/\.{1,2}$/.test(repo);
}

async function githubRequest(config, path, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let response;
  try {
    response = await fetch(`${SYNC_API}${config.repo}${path}`, {
      method,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: accept, Authorization: `Bearer ${config.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch {
    throw new SyncError('Brak połączenia. Zmiany są zapisane na tym urządzeniu i wyślą się później.');
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401) throw new SyncError('Klucz dostępu wygasł lub został unieważniony. Połącz się ponownie w Ustawieniach.', { stop: true });
  if (response.status === 403 || response.status === 429) {
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') throw new SyncError('GitHub prosi o przerwę. Spróbuję ponownie za chwilę.');
    throw new SyncError('Klucz nie ma prawa zapisu. Nadaj mu uprawnienie Contents: Read and write.', { stop: true });
  }
  if (response.status >= 500) throw new SyncError('GitHub chwilowo nie odpowiada. Spróbuję ponownie za chwilę.');
  return response;
}

// Repozytorium musi istnieć i być prywatne.
async function verifySyncRepo(config) {
  const response = await githubRequest(config, '');
  if (response.status === 404) throw new SyncError('Nie znaleziono repozytorium albo klucz nie ma do niego dostępu.', { stop: true });
  if (!response.ok) throw new SyncError(`GitHub odpowiedział błędem ${response.status}.`);
  if ((await response.json()).private !== true) throw new SyncError('To repozytorium jest publiczne. Dla bezpieczeństwa aplikacja nie zapisze w nim danych.', { stop: true });
}

async function listSyncFiles(config) {
  const response = await githubRequest(config, '/contents/');
  // Dostęp sprawdził verifySyncRepo, więc 404 oznacza tu puste repozytorium.
  if (response.status === 404) return {};
  if (!response.ok) throw new SyncError(`GitHub odpowiedział błędem ${response.status}.`);
  const list = await response.json();
  return Object.fromEntries((Array.isArray(list) ? list : []).filter(item => item.type === 'file' && item.name in syncProfile.kinds).map(item => [item.name, item.sha]));
}

async function downloadSyncFile(config, file, sha) {
  const response = await githubRequest(config, `/git/blobs/${encodeURIComponent(sha)}`, { accept: 'application/vnd.github.raw+json' });
  if (!response.ok) throw new SyncError(`Nie udało się pobrać pliku ${file}.`);
  return unpackSyncFile(file, await response.text());
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

// Zwraca nowe sha albo null, gdy ktoś zapisał plik wcześniej (wtedy scalamy od nowa).
async function uploadSyncFile(config, file, text, sha) {
  const response = await githubRequest(config, `/contents/${file}`, { method: 'PUT', body: { message: `Dieta: ${file.replace('.json', '')}`, content: toBase64(text), ...(sha ? { sha } : {}) } });
  if (response.status === 409 || response.status === 422) return null;
  if (response.status === 404) throw new SyncError('Klucz nie ma prawa zapisu. Nadaj mu uprawnienie Contents: Read and write.', { stop: true });
  if (!response.ok) throw new SyncError(`Nie udało się wysłać pliku ${file}.`);
  return (await response.json()).content.sha;
}

// ---------- Przebieg synchronizacji ----------

let syncRunning = false;
let syncRepoVerified = false;
let syncLastInteraction = 0;

// Pytanie z dwiema odpowiedziami. Zwraca wartość wybranego przycisku.
function askSync(title, text, lines, answers) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'plan-dialog sync-question';
    const content = document.createElement('div');
    content.className = 'plan-dialog-content';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    const list = document.createElement('ul');
    lines.slice(0, 8).concat(lines.length > 8 ? [`i jeszcze ${lines.length - 8}`] : []).forEach(line => {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    });
    const actions = document.createElement('div');
    actions.className = 'plan-dialog-actions';
    Object.entries(answers).forEach(([value, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.answer = value;
      button.textContent = label;
      button.addEventListener('click', () => {
        dialog.close();
        dialog.remove();
        resolve(value);
      });
      actions.append(button);
    });
    dialog.addEventListener('cancel', event => event.preventDefault()); // trzeba wybrać
    content.append(heading, paragraph, list, actions);
    dialog.append(content);
    document.body.append(dialog);
    dialog.showModal();
  });
}

// Nie odświeżamy strony pod palcem ani pod otwartym oknem.
function isPageBusy() {
  if (syncProfile.isBusy()) return true;
  const quiet = document.activeElement?.tagName === 'SELECT' ? 8000 : 2000;
  return Date.now() - syncLastInteraction < quiet;
}

// Znikło naraz dużo wpisów (np. przeglądarka zgubiła dane): nie usuwamy ich wszędzie bez pytania.
// left - ile wpisów zostało. Zwraca „base” do scalania albo null, gdy wpisy mają wrócić z GitHuba.
async function checkMassLoss(state, remote, file, local, base, title, describe, lines = () => [], left = Object.keys(local).length) {
  const lost = Object.keys(base || {}).filter(key => !local[key]);
  if (!lost.length || (lost.length < SYNC_MASS_LOSS && left)) return base;
  const answer = await askSync(title, describe(lost.length), lines(lost), { restore: 'Przywróć je', delete: 'Usuń je wszędzie' });
  const known = Object.fromEntries(Object.entries(base).filter(([key]) => !lost.includes(key)));
  if (answer === 'restore') {
    // Zapomniany stan pliku wymusza jego ponowne pobranie i dołożenie brakujących wpisów.
    state.files[file] = { sha: '', hash: '', base: known };
    return null;
  }
  if (remote[file]) lost.forEach(key => { delete remote[file][key]; });
  return known;
}

function askConflicts(conflicts) {
  return askSync('Zmiany na dwóch urządzeniach', 'To samo zmieniono tutaj i na innym urządzeniu. Którą wersję zostawić?', conflicts, { local: 'Z tego urządzenia', remote: 'Z drugiego urządzenia' });
}

async function mergePlannerSync(remote, state) {
  let choice = null;
  let recipeBase = state.files[SYNC_RECIPES_FILE]?.base;
  for (;;) {
    checkForWeekRollover();
    const local = readLocalSync();
    const merged = { ...local };
    const conflicts = [];
    const currentWeekId = getCurrentWeekMetadata().id;

    recipeBase = await checkMassLoss(state, remote, SYNC_RECIPES_FILE, local[SYNC_RECIPES_FILE], recipeBase, 'Brakuje przepisów', count => `Na tym urządzeniu nie ma ${count} przepisów, które są na GitHubie.`, lost => lost);
    if (recipeBase === null) return null;

    if (remote[SYNC_RECIPES_FILE]) merged[SYNC_RECIPES_FILE] = mergeRecipeMaps(recipeBase, local[SYNC_RECIPES_FILE], remote[SYNC_RECIPES_FILE], conflicts, choice);
    const remotePlan = remote[SYNC_PLAN_FILE];
    if (remotePlan) {
      merged[SYNC_PLAN_FILE] = mergePlans(planWithoutPastWeeks(state.files[SYNC_PLAN_FILE]?.base, currentWeekId), planWithoutPastWeeks(local[SYNC_PLAN_FILE], currentWeekId), planWithoutPastWeeks(remotePlan, currentWeekId), conflicts, choice);
    }
    // Miniony tydzień zmieniany ostatnio na innym urządzeniu trafia do historii w tamtej wersji.
    const past = Object.fromEntries(Object.entries(remotePlan?.weeks || {}).filter(([id, week]) => id < currentWeekId && (Object.keys(week.days).length || week.extras))
      .map(([id, week]) => [id, weekToDraft(id, week, merged[SYNC_RECIPES_FILE])]));
    merged[SYNC_HISTORY_FILE] = mergeHistories(remote[SYNC_HISTORY_FILE], local[SYNC_HISTORY_FILE], past);

    if (!conflicts.length || choice) return { local, merged };
    choice = await askConflicts(conflicts);
  }
}

// Część planera. Nazwy z app.js są w funkcjach, bo na innych stronach tego pliku nie ma.
const plannerSync = {
  kinds: PLANNER_KINDS,
  read: readLocalSync,
  write: writeLocalSync,
  merge: mergePlannerSync,
  reload: () => reloadPlannerFromStorage(),
  isBusy: () => Boolean(document.querySelector('dialog[open]:not(#shopping-list-dialog)')), // lista zakupów może być otwarta
  get watchedKeys() {
    return [STORAGE_KEY, WEEKLY_DRAFT_KEY, NEXT_DRAFT_KEY, SHOPPING_CHECKED_KEY, NEXT_SHOPPING_CHECKED_KEY, CUSTOM_SUBSTITUTES_KEY, WEEKLY_ARCHIVE_KEY];
  }
};
let syncProfile = plannerSync;

function saveSyncState(state) {
  localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
}

// Zapis na urządzeniu: wszystko albo nic (np. gdy zabraknie miejsca).
function applySync(merged, local, state) {
  const before = Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]));
  try {
    syncProfile.write(merged, local);
    saveSyncState(state);
  } catch {
    Object.keys(localStorage).forEach(key => localStorage.removeItem(key));
    Object.entries(before).forEach(([key, value]) => localStorage.setItem(key, value));
    throw new SyncError('Za mało miejsca w przeglądarce, żeby zapisać dane z GitHuba.', { stop: true });
  }
}

async function runSync(config) {
  const { kinds } = syncProfile;
  const files = Object.keys(kinds);
  if (!syncRepoVerified) {
    await verifySyncRepo(config);
    syncRepoVerified = true;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = readSyncState();
    const listed = await listSyncFiles(config);
    const remote = {};
    await Promise.all(files.map(async file => {
      if (!listed[file]) delete state.files[file];
      else if (listed[file] !== state.files[file]?.sha) remote[file] = await downloadSyncFile(config, file, listed[file]);
    }));
    while (Object.keys(remote).length && isPageBusy()) await new Promise(resolve => setTimeout(resolve, 1000));

    const remoteHashes = Object.fromEntries(Object.entries(remote).map(([file, data]) => [file, kinds[file].hash(data)]));
    const remoteBases = Object.fromEntries(Object.entries(remote).map(([file, data]) => [file, structuredClone(kinds[file].base(data))]));
    const result = await syncProfile.merge(remote, state);
    if (!result) {
      saveSyncState(state);
      continue;
    }
    if (!readSyncConfig()) return; // w międzyczasie odłączono urządzenie
    const { local, merged } = result;
    Object.keys(remote).forEach(file => { state.files[file] = { sha: listed[file], hash: remoteHashes[file], base: remoteBases[file] }; });
    const changed = files.some(file => kinds[file].hash(merged[file]) !== kinds[file].hash(local[file]));
    applySync(changed ? merged : local, local, state);
    if (changed) syncProfile.reload();

    let outdated = false;
    for (const file of files) {
      const kind = kinds[file];
      const hash = kind.hash(merged[file]);
      if (hash === state.files[file]?.hash) continue;
      const sha = await uploadSyncFile(config, file, packSyncFile(file, merged[file]), listed[file]);
      if (!sha) {
        outdated = true;
        break;
      }
      state.files[file] = { sha, hash, base: kind.base(merged[file]) };
      saveSyncState(state);
    }
    if (!outdated) {
      state.lastSync = new Date().toISOString();
      saveSyncState(state);
      return;
    }
  }
  throw new SyncError('Inne urządzenie właśnie zapisuje dane. Spróbuję ponownie za chwilę.');
}

function hasUnsentChanges() {
  const { files } = readSyncState();
  const local = syncProfile.read();
  return Object.entries(syncProfile.kinds).some(([file, kind]) => kind.hash(local[file]) !== files[file]?.hash);
}

function showSyncStatus(text, warning = false) {
  const status = document.getElementById('sync-status');
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('is-warning', warning);
}

// Zwraca true po udanej synchronizacji, a błąd w razie niepowodzenia.
let syncedHere = false; // ta strona zdążyła się już zsynchronizować
async function syncNow() {
  const config = readSyncConfig();
  if (!config || syncRunning) return false;
  syncRunning = true;
  try {
    const run = () => runSync(config);
    await (navigator.locks ? navigator.locks.request('dieta-sync', run) : run());
    syncedHere = true;
    showSyncStatus(`Zsynchronizowano ${new Date().toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`);
    return true;
  } catch (error) {
    const known = error instanceof SyncError;
    showSyncStatus(known ? error.message : 'Synchronizacja się nie udała. Dane są zapisane na tym urządzeniu.', true);
    return known ? error : new SyncError(String(error?.message || error));
  } finally {
    syncRunning = false;
  }
}

// Włącza synchronizację na stronie: domyślnie planera albo podanej części.
function setupSync(profile = syncProfile) {
  syncProfile = profile;
  if (!readSyncConfig()) return; // na stronie zostaje „nie jest połączone”
  showSyncStatus('Synchronizuję…');
  const CHECK_MS = 5000;
  const PULL_MS = 60000;
  let waitUntil = 0;
  let lastRun = 0;
  let watched = '';
  const attempt = async () => {
    if (syncRunning) return;
    lastRun = Date.now();
    const result = await syncNow();
    if (result instanceof SyncError) waitUntil = result.stop ? Infinity : Date.now() + PULL_MS;
    lastRun = Date.now();
  };
  const watchedData = () => syncProfile.watchedKeys.map(key => localStorage.getItem(key) || '').join('\n');
  ['pointerdown', 'keydown', 'change'].forEach(type => document.addEventListener(type, () => { syncLastInteraction = Date.now(); }, true));
  setInterval(() => {
    if (document.hidden || syncRunning || Date.now() < waitUntil) return;
    const data = watchedData();
    const changed = data !== watched;
    watched = data;
    if (changed ? hasUnsentChanges() : Date.now() - lastRun > PULL_MS) attempt();
  }, CHECK_MS);
  const retry = () => {
    if (waitUntil !== Infinity) attempt();
  };
  window.addEventListener('online', retry);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || hasUnsentChanges()) retry();
  });
  watched = watchedData();
  attempt();
}

// ---------- Strona „Ustawienia” ----------

// Czy na GitHubie są zmiany, których to urządzenie jeszcze nie pobrało. Tylko sprawdza, niczego nie zmienia.
// Zwraca nazwy modułów do otwarcia albo null, gdy nie udało się sprawdzić.
async function modulesToSync() {
  const config = readSyncConfig();
  if (!config) return [];
  try {
    const response = await githubRequest(config, '/contents/');
    if (response.status === 404) return []; // puste repozytorium
    if (!response.ok) return null;
    const { files } = readSyncState();
    const newer = (await response.json()).filter(item => item.sha !== files[item.name]?.sha).map(item => item.name);
    return [
      ...([SYNC_RECIPES_FILE, SYNC_PLAN_FILE, SYNC_HISTORY_FILE].some(file => newer.includes(file)) ? ['Przepisy i plan'] : []),
      ...(newer.includes('pomiary.json') ? ['Pomiary i postępy'] : [])
    ];
  } catch {
    return null;
  }
}

function setupSyncSettings() {
  const form = document.getElementById('sync-form');
  if (!form) return;
  const message = document.getElementById('sync-message');
  const say = (text, isError = false) => {
    message.textContent = text;
    message.classList.toggle('is-error', isError);
  };
  const render = () => {
    const config = readSyncConfig();
    const { lastSync } = readSyncState();
    form.hidden = Boolean(config);
    document.getElementById('sync-connected').hidden = !config;
    document.getElementById('sync-info').textContent = config
      ? `Połączono z ${config.repo}. ${lastSync ? `Ostatnia synchronizacja: ${new Date(lastSync).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}.` : 'Otwórz „Przepisy i plan” oraz „Pomiary”, żeby zacząć.'}`
      : 'Te same dane na wszystkich urządzeniach.';
    document.getElementById('privacy-note').textContent = config
      ? 'Dane są też w Twoim prywatnym repozytorium GitHub.'
      : 'Dane nigdzie nie są wysyłane.';
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const { repo, token } = form.elements;
    const config = { repo: repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token: token.value.trim() };
    if (!isSyncRepo(config.repo)) return say('Wpisz repozytorium w postaci login/nazwa.', true);
    // Klasyczne klucze (ghp_) otwierają wszystkie repozytoria, więc ich nie przyjmujemy.
    if (!/^github_pat_\w+$/.test(config.token)) return say('To nie jest klucz „fine-grained”. Powinien zaczynać się od github_pat_.', true);
    const button = form.querySelector('button');
    button.disabled = true;
    say('Sprawdzam połączenie…');
    try {
      await verifySyncRepo(config);
      localStorage.removeItem(SYNC_STATE_KEY);
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
      form.reset();
      render();
      say('Połączono. Klucz jest zapisany tylko na tym urządzeniu.');
    } catch (error) {
      say(error instanceof SyncError ? error.message : 'Nie udało się połączyć.', true);
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById('sync-disconnect').addEventListener('click', () => {
    if (!confirm('Odłączyć to urządzenie? Klucz zostanie z niego usunięty. Dane zostaną i tutaj, i na GitHubie.')) return;
    localStorage.removeItem(SYNC_CONFIG_KEY);
    localStorage.removeItem(SYNC_STATE_KEY);
    render();
    say('Odłączono. Jeśli klucz mógł trafić w obce ręce, usuń go też na GitHubie.');
  });
  render();
}

// Service worker działa tylko przez http(s) - przy otwieraniu pliku z dysku aplikacja działa bez niego.
function registerPwa() {
  if (!/^https?:$/.test(location.protocol)) return;
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = 'manifest.webmanifest';
  document.head.appendChild(manifest);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// Moduł otwarty w kolumnie strony „Wszystkie moduły”: bez własnego paska, a linki do innych modułów otwiera tamta strona.
if (window.parent !== window) {
  document.documentElement.classList.add('is-column');
  document.addEventListener('click', event => {
    const href = event.target.closest?.('a[href]')?.getAttribute('href') || '';
    if (!/^app-[a-z]+\.html(#[\w-]*)?$/.test(href)) return;
    event.preventDefault();
    window.parent.postMessage({ openModule: href }, '*'); // sam adres modułu, bez danych
  });
  // Połączono albo odłączono GitHuba w kolumnie „Ustawienia”
  window.addEventListener('storage', event => {
    if (event.key === SYNC_CONFIG_KEY) location.reload();
  });
}

window.addEventListener('DOMContentLoaded', () => {
  registerPwa();
  setupSyncSettings();
});

// Tydzień diety: tydzień startu pomiarów (albo najstarszego pomiaru) to 0, od następnego poniedziałku 1. Jest tutaj, bo ten plik wczytuje każda strona.
const mondayDate = day => {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  return date;
};

// Poniedziałek tygodnia 0 albo null, gdy nie ma jeszcze pomiarów. Wcześniejszych tygodni nie ma na listach do wyboru.
function dietStartWeek() {
  const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const measured = ['measurements_weight_v1', 'measurements_circumference_v1'].flatMap(key => {
    const list = read(key);
    return Array.isArray(list) ? list.map(item => item?.date).filter(isDate) : [];
  });
  const chosen = read('measurements_profile_v1')?.startDate;
  const start = isDate(chosen) ? chosen : measured.sort()[0];
  if (!start) return null;
  const monday = mondayDate(start);
  return [monday.getFullYear(), String(monday.getMonth() + 1).padStart(2, '0'), String(monday.getDate()).padStart(2, '0')].join('-');
}

// Numer tygodnia diety albo null: nie ma jeszcze pomiarów lub to tydzień sprzed startu.
function dietWeekNumber(day) {
  const start = dietStartWeek();
  if (!start) return null;
  const number = Math.round((mondayDate(day) - mondayDate(start)) / (7 * 86400000));
  return number >= 0 ? number : null;
}

// Np. „21.12–27.12”.
function weekDates(day) {
  const monday = mondayDate(day);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return [monday, sunday].map(date => date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })).join('–');
}

// Np. „Tydzień 5 (21.12–27.12)”, a bez numeru „Tydzień 21.12–27.12.2026”. word: inna forma słowa, np. „tygodnia”.
function dietWeekName(day, word = 'Tydzień') {
  const number = dietWeekNumber(day);
  if (number !== null) return `${word} ${number} (${weekDates(day)})`;
  const sunday = mondayDate(day);
  sunday.setDate(sunday.getDate() + 6);
  return `${word} ${weekDates(day)}.${sunday.getFullYear()}`;
}

// Dzień jak w Planie tygodniowym: „Poniedziałek | 28.12.2026”. before: np. „Dzisiaj”, time: np. „17:30”.
function dayNameHtml(day, { before = '', time = '' } = {}) {
  const date = new Date(`${day}T00:00:00`);
  const name = date.toLocaleDateString('pl-PL', { weekday: 'long' });
  const numbers = date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `<span class="day-name">${before ? `${before}, ${name}` : name[0].toUpperCase() + name.slice(1)} <span class="day-date">| ${numbers}${time ? `, ${time}` : ''}</span></span>`;
}

// Cel z „Moich danych” na pasku modułów. Bez wybranego celu go nie ma.
const GOALS = { loss: 'redukcja wagi', maintain: 'utrzymanie wagi', gain: 'budowanie masy' };

function renderNavGoal() {
  const link = document.querySelector('.nav-goal:not(.nav-warnings)');
  if (!link) return; // strona główna
  let goal = '';
  try { goal = JSON.parse(localStorage.getItem('measurements_profile_v1') || 'null')?.goal; } catch { /* zepsuty zapis: bez celu */ }
  link.hidden = !Object.hasOwn(GOALS, goal);
  link.textContent = link.hidden ? '' : `Cel: ${GOALS[goal]}`;
}

window.addEventListener('pageshow', renderNavGoal);
window.addEventListener('storage', renderNavGoal);
