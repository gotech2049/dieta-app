const STORAGE_KEY = 'planner_premium_recipes_v1';
const WEEKLY_DRAFT_KEY = 'planner_premium_weekly_draft_v1';
const WEEKLY_ARCHIVE_KEY = 'planner_premium_weekly_archive_v1';
const ACTIVE_WEEK_KEY = 'planner_premium_active_week_v1';
// Plan przygotowany na następny tydzień. W poniedziałek staje się bieżącym (promoteNextWeek).
const NEXT_DRAFT_KEY = 'planner_premium_next_draft_v1';
const NEXT_PORTIONS_KEY = 'planner_premium_next_portions_v1';
const NEXT_SHOPPING_CHECKED_KEY = 'planner_premium_next_shopping_checked_v1';
const NEXT_SWAPS_KEY = 'planner_premium_next_swaps_v1';
const NEXT_WEEK_KEYS = [NEXT_DRAFT_KEY, NEXT_PORTIONS_KEY, NEXT_SHOPPING_CHECKED_KEY, NEXT_SWAPS_KEY];
// Zamienione składniki: { dzień: { posiłek: { klucz składnika: { name, nutrition } } } }.
const SWAPS_KEY = 'planner_premium_swaps_v1';
// Zamienniki dopisane przez użytkownika: { klucz składnika: [{ name, nutrition }] }.
const CUSTOM_SUBSTITUTES_KEY = 'planner_premium_custom_substitutes_v1';
const MEAL_EATEN_KEY = 'planner_premium_meal_eaten_v1';
// Odstępstwa od planu w bieżącym tygodniu: { skipped: { dzień: { posiłek: true } }, extras: { dzień: { id: { name, calories, portion, meal, eaten } } } }, opis w core.js.
const DAY_CHANGES_KEY = 'planner_premium_day_changes_v1';
const PORTIONS_KEY = 'planner_premium_portions_v1';
const SHOPPING_CHECKED_KEY = 'planner_premium_shopping_checked_v1';
const MEAL_LABELS = { 'śniadanie': 'Śniadanie', lunch: 'II śniadanie', obiad: 'Obiad', kolacja: 'Kolacja' };
const OUTSIDE_OPTION = '__spoza__'; // pozycja „+ Spoza bazy przepisów” na liście dań
let weeklyPlanReady = false;
// Tydzień pokazywany w planie: 'current' albo 'next'.
let plannerWeek = 'current';
// Id oglądanego minionego tygodnia albo null. To tylko podgląd: plan pod spodem jest wtedy bieżący.
let pastWeek = null;

function readRecipes() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return [];
  try {
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecipes(recipes) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(recipes));
}

const RECIPES_DIR = 'data';
const DATA_INDEX_FILE = 'recipes-index.js';
const DELETED_RECIPES_KEY = 'planner_premium_deleted_recipes_v1';
// Data importu, który zastąpił całą bazę: przepisy z recipes-index.js nie nowsze niż import są pomijane.
const RECIPES_REPLACED_KEY = 'planner_premium_recipes_replaced_v1';
const RECIPE_FILE_FIELDS = ['name', 'type', 'calories', 'protein', 'fat', 'carbs', 'description', 'ingredients', 'replacements', 'createdAt', 'updatedAt'];
function formatRecipeDate(value) {
  const time = Date.parse(value || '');
  if (!Number.isFinite(time)) return 'brak daty';
  return new Date(time).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
}

function cleanRecipe(recipe) {
  const clean = {};
  RECIPE_FILE_FIELDS.forEach(field => {
    if (recipe?.[field] !== undefined) clean[field] = recipe[field];
  });
  return clean;
}

// Nazwy usuniętych przepisów z datą usunięcia - chronią przed ponownym wczytaniem starej kopii z pliku/indeksu.
function readDeletedRecipes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DELETED_RECIPES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function markRecipeDeleted(name) {
  const deleted = readDeletedRecipes();
  deleted[normalizeRecipeName(name)] = new Date().toISOString();
  localStorage.setItem(DELETED_RECIPES_KEY, JSON.stringify(deleted));
}

function unmarkRecipeDeleted(name) {
  const deleted = readDeletedRecipes();
  delete deleted[normalizeRecipeName(name)];
  localStorage.setItem(DELETED_RECIPES_KEY, JSON.stringify(deleted));
}

function isRecipeDeleted(recipe, deleted = readDeletedRecipes()) {
  const deletedAt = Date.parse(deleted[normalizeRecipeName(recipe?.name)] || '');
  if (!Number.isFinite(deletedAt)) return false;
  return Math.max(recipeTime(recipe, 'updatedAt'), recipeTime(recipe, 'createdAt')) <= deletedAt;
}

function mergeRecipeSources(fileRecipes, localRecipes, filesAreComplete) {
  const deleted = readDeletedRecipes();
  const byName = new Map();
  const fileNames = new Set();

  fileRecipes.forEach(recipe => {
    if (!recipe?.name || isRecipeDeleted(recipe, deleted)) return;
    const key = normalizeRecipeName(recipe.name);
    fileNames.add(key);
    if (!byName.has(key)) byName.set(key, { ...recipe });
  });

  localRecipes.forEach(recipe => {
    if (!recipe?.name || isRecipeDeleted(recipe, deleted)) return;
    const key = normalizeRecipeName(recipe.name);
    const fromFile = byName.get(key);
    if (!fromFile) {
      const localOnly = { ...recipe };
      if (filesAreComplete) delete localOnly.fileName;
      byName.set(key, localOnly);
      return;
    }
    // Lokalna wersja wygrywa tylko, jeśli jest nowsza niż plik (np. edycja bez dostępu do folderu).
    if (recipeTime(recipe, 'updatedAt') > recipeTime(fromFile, 'updatedAt')) {
      byName.set(key, {
        ...recipe,
        fileName: fromFile.fileName,
        createdAt: fromFile.createdAt || recipe.createdAt
      });
    }
  });

  const now = new Date().toISOString();
  return [...byName.values()]
    // fileName to pozostałość po osobnych plikach przepisów (teraz jest jeden recipes-index.js).
    .map(({ fileName, ...recipe }) => ({ ...recipe, createdAt: recipe.createdAt || now }))
    .sort((a, b) => recipeTime(b, 'createdAt') - recipeTime(a, 'createdAt'));
}

function readIndexedRecipes() {
  return Array.isArray(window.PLANNER_DATA_RECIPES) ? window.PLANNER_DATA_RECIPES : null;
}

function loadRecipesFromIndex() {
  const indexed = readIndexedRecipes();
  const replacedAt = Date.parse(localStorage.getItem(RECIPES_REPLACED_KEY) || '') || 0;
  const fileRecipes = (indexed || []).filter(recipe => !replacedAt
    || Math.max(recipeTime(recipe, 'updatedAt'), recipeTime(recipe, 'createdAt')) > replacedAt);
  const merged = mergeRecipeSources(fileRecipes, readRecipes(), Boolean(indexed));
  saveRecipes(merged);
  return merged;
}

// Skrypt indeksu bywa wczytany z pamięci podręcznej (service worker, przeglądarka) w starej wersji -
// przed odtworzeniem planu pobieramy go jeszcze raz prosto z serwera, żeby nie zgubić wyborów z nowych przepisów.
async function fetchFreshIndex() {
  if (!/^https?:$/.test(location.protocol)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${RECIPES_DIR}/${DATA_INDEX_FILE}`, { cache: 'no-store', signal: controller.signal });
    return response.ok ? parseRecipeIndexScript(await response.text()) : null;
  } catch {
    return null; // Brak połączenia - zostaje wersja z pamięci podręcznej.
  } finally {
    clearTimeout(timer);
  }
}

// Zapisuje przepis w bazie przeglądarki: nowy na początku listy, edytowany w miejscu oryginału
// (z zachowaniem daty dodania; przy zmianie nazwy stara nazwa trafia na listę usuniętych).
function storeRecipe(recipe, original = null) {
  const all = readRecipes();
  if (original) {
    recipe.createdAt = original.createdAt || recipe.createdAt;
    if (!sameRecipeName(original, recipe)) {
      markRecipeDeleted(original.name);
      renameRecipeInPlans(original.name, recipe.name);
    }
  }
  unmarkRecipeDeleted(recipe.name);
  saveRecipes(original
    ? all.map(item => (sameRecipeName(item, original) ? recipe : item))
    : [recipe, ...all]);
  refreshRecipeViews();
  return recipe;
}

// Po zmianie nazwy danie zostaje w planie: w tygodniu na ekranie i w szkicu drugiego tygodnia.
function renameRecipeInPlans(oldName, newName) {
  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    if (!select.value || !sameRecipeName(select.value, oldName)) return;
    select.add(new Option(newName, newName));
    select.value = newName;
  });
  const otherKey = isNextWeek() ? WEEKLY_DRAFT_KEY : NEXT_DRAFT_KEY;
  const other = readWeeklyDraft(otherKey);
  if (!other) return;
  Object.values(other.meals || {}).forEach(day => Object.values(day || {}).forEach(meal => {
    if (meal?.name && sameRecipeName(meal, oldName)) meal.name = newName;
  }));
  localStorage.setItem(otherKey, JSON.stringify(other));
}

async function deleteRecipe(name) {
  if (!confirm(`Usunąć przepis „${name}”? Zniknie z bazy przepisów.`)) return false;

  saveRecipes(readRecipes().filter(recipe => !sameRecipeName(recipe, name)));
  markRecipeDeleted(name);
  refreshRecipeViews();
  showPlannerMessage('Przepis został usunięty.');
  return true;
}

// Jedno miejsce odświeżania wszystkich widoków przepisów: plan, centrum przepisów, podpowiedzi składników.
function refreshRecipeViews() {
  renderMealSelectors(readRecipes());
  renderRecipeDrawer();
  renderIngredientSuggestions();
}

let recipeRows = [];

// Przepisy z bazy; saved = przepis jest też w recipes-index.js, a nie tylko w przeglądarce.
function collectRecipeRows() {
  const indexed = readIndexedRecipes();
  const inFile = new Set((indexed || []).map(recipe => normalizeRecipeName(recipe.name)));
  // Przy synchronizacji (i na stronie bez pliku z przepisami) to oznaczenie nic nie mówi.
  const everywhere = !indexed || Boolean(readSyncConfig());
  return readRecipes().map(recipe => ({ recipe, saved: everywhere || inFile.has(normalizeRecipeName(recipe.name)) }));
}
function recipeMatchesSearch(recipe, query) {
  const needle = foldPolish(query).trim();
  if (!needle) return true;
  return [recipe.name, ...(recipe.ingredients || []).map(item => item.name)].some(text => foldPolish(text).includes(needle));
}

const RECIPE_SORTS = {
  newest: (a, b) => recipeTime(b.recipe, 'createdAt') - recipeTime(a.recipe, 'createdAt'),
  name: (a, b) => String(a.recipe.name).localeCompare(String(b.recipe.name), 'pl'),
  'kcal-asc': (a, b) => (Number(a.recipe.calories) || 0) - (Number(b.recipe.calories) || 0),
  'kcal-desc': (a, b) => (Number(b.recipe.calories) || 0) - (Number(a.recipe.calories) || 0)
};

// Zakładka „Baza”: wyszukiwanie, filtr typu, sortowanie i informacja, gdzie zapisany jest przepis.
function renderRecipeDrawer() {
  const list = document.getElementById('saved-recipe-list');
  if (!list) return;
  const allRows = collectRecipeRows();
  const query = document.getElementById('recipe-search')?.value || '';
  const type = document.getElementById('recipe-type-filter')?.value || '';
  const sort = RECIPE_SORTS[document.getElementById('recipe-sort')?.value] || RECIPE_SORTS.newest;
  recipeRows = allRows
    .filter(row => (!type || row.recipe.type === type) && recipeMatchesSearch(row.recipe, query))
    .sort((a, b) => sort(a, b) || String(a.recipe.name).localeCompare(String(b.recipe.name), 'pl'));

  const summary = document.getElementById('recipe-list-summary');
  if (summary) {
    const filtered = recipeRows.length !== allRows.length ? `Pokazano ${recipeRows.length} z ${allRows.length} przepisów.` : `Przepisów w bazie: ${allRows.length}.`;
    summary.textContent = filtered;
  }

  if (!allRows.length) {
    list.innerHTML = '<li class="recipe-list-empty">Brak przepisów. Dodaj pierwszy w zakładce „Nowy przepis” albo wczytaj w zakładce „Dodaj z pliku”.</li>';
  } else if (!recipeRows.length) {
    list.innerHTML = '<li class="recipe-list-empty">Brak przepisów pasujących do wyszukiwania.</li>';
  } else {
    list.innerHTML = recipeRows.map((row, index) => {
      const { recipe } = row;
      const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
      const previewIngredients = ingredients.slice(0, 3).map(item => item.name).join(', ');
      const extraCount = Math.max(0, ingredients.length - 3);
      return `
        <li class="recipe-list-row">
          <button type="button" class="recipe-item" data-row="${index}">
            <strong>${escapeHtml(recipe.name)}${row.saved ? '' : '<span class="recipe-badge">tylko w przeglądarce</span>'}</strong>
            <small>${escapeHtml(recipeTypeLabel(recipe.type))} • ${Number(recipe.calories) || 0} kcal${hasMacros(recipe) ? ` • ${escapeHtml(formatMacros(recipe))}` : ''}</small>
            <div class="recipe-ingredients">
              <span>${previewIngredients ? `${escapeHtml(previewIngredients)}${extraCount ? `, +${extraCount}` : ''}` : 'Brak składników'}</span>
            </div>
            <small>Dodano: ${escapeHtml(formatRecipeDate(recipe.createdAt))}</small>
          </button>
        </li>
      `;
    }).join('');
  }
}


function openRecipePreview(recipe, { saved = false } = {}) {
  const { description, measures } = splitHouseholdMeasures(recipe.description);
  const ingredients = (recipe.ingredients || []).map(item => `<li>${escapeHtml(formatIngredientLine(item, 1, measures))}</li>`).join('') || '<li>Brak składników</li>';
  const replacements = (recipe.replacements || []).map(item => `<li>${escapeHtml(item.ingredient)}: ${escapeHtml((item.options || []).join(', ') || 'brak')}</li>`).join('');
  const macros = hasMacros(recipe) ? `<div>Makro na porcję: ${escapeHtml(formatMacros(recipe))}</div>` : '';
  document.getElementById('recipe-preview-title').textContent = recipe.name;
  document.getElementById('recipe-preview-details').innerHTML = `
    <div><strong>${escapeHtml(recipeTypeLabel(recipe.type))} | ${Number(recipe.calories) || 0} kcal</strong></div>
    ${macros}
    <div>Dodano: ${escapeHtml(formatRecipeDate(recipe.createdAt))}${saved ? '' : ' • tylko w przeglądarce'}</div>
    <div class="recipe-description">${escapeHtml(recipe.description || 'Brak opisu.')}</div>
    <div><strong>Składniki</strong><ul>${ingredients}</ul></div>
    ${replacements ? `<div><strong>Zamienniki</strong><ul>${replacements}</ul></div>` : ''}
  `;
  const dialog = document.getElementById('recipe-preview-dialog');
  dialog.dataset.recipeName = recipe.name;
  document.getElementById('recipe-plan-day').value = getActivePlannerDay() || DAYS[(new Date().getDay() + 6) % 7];
  // Deser i napój nie mają własnego posiłku w planie - domyślnie II śniadanie.
  document.getElementById('recipe-plan-meal').value = MEAL_TYPES.includes(recipe.type) ? recipe.type : 'lunch';
  dialog.showModal();
  // Bez tego przeglądarka wybiera listę „Dodaj do planu” i otwiera okno przewinięte na sam dół.
  document.getElementById('recipe-preview-title').focus();
  dialog.scrollTop = 0;
}

// Wstawia przepis do wybranego posiłku w planie tygodnia (jak wybór z listy w planie).
function addRecipeToPlan(name, day, meal) {
  if (pastWeek) movePlannerWeek('today'); // minionego tygodnia się nie zmienia
  const target = document.querySelector(`select[data-day="${day}"][data-meal="${meal}"]`);
  const option = target && [...target.options].find(item => sameRecipeName(item.value, name));
  if (!option) {
    showPlannerMessage(`Nie można dodać „${name}” do planu - odśwież stronę i spróbuj ponownie.`);
    return false;
  }
  target.value = option.value;
  target.dispatchEvent(new Event('change', { bubbles: true }));
  showPlannerMessage(`${MEAL_LABELS[meal]} w dniu ${day}: dodano „${option.value}”.`);
  return true;
}

const RECIPE_HUB_TABS = ['base', 'editor', 'import'];

// Formularz jest wspólny, ale należy do zakładki, z której przepis pochodzi:
// edycja do „Bazy”, przepisy z pliku do „Dodaj z pliku”, a nowy do „Nowy przepis”.
function selectRecipeHubTab(tab) {
  const owner = { edit: 'base', import: 'import' }[recipeEditor.mode] || 'editor';
  const active = tab === 'editor' ? owner : RECIPE_HUB_TABS.includes(tab) ? tab : 'base';
  RECIPE_HUB_TABS.forEach(name => {
    const button = document.getElementById(`hub-tab-${name}`);
    button.setAttribute('aria-selected', String(name === active));
    button.tabIndex = name === active ? 0 : -1;
    document.getElementById(`hub-panel-${name}`).hidden = name !== (active === owner ? 'editor' : active);
  });
}

// Przejście kliknięciem w zakładkę. Kończy edycję (pyta, jeśli są niezapisane zmiany), importu nie przerywa.
function openRecipeHubTab(tab) {
  if (recipeEditor.mode === 'edit') {
    if (editorHasUnsavedWork() && !confirm(`Masz niezapisane zmiany w „${recipeEditor.original.name}”. Porzucić je?`)) return;
    resetRecipeEditor();
  }
  if (tab === 'editor' && isEditorImporting()) showPlannerMessage('Najpierw dokończ albo zakończ import przepisów z pliku.');
  selectRecipeHubTab(tab);
}

// Otwiera centrum przepisów na wybranej zakładce (z dowolnego miejsca aplikacji).
function openRecipesHub(tab = 'base') {
  const dialog = document.getElementById('recipe-dialog');
  const shoppingDialog = document.getElementById('shopping-list-dialog');
  if (shoppingDialog?.open) shoppingDialog.close();
  if (!dialog.open) dialog.showModal();
  document.getElementById('show-recipe-tab').hidden = true;
  document.getElementById('show-shopping-list-tab').hidden = true;
  selectRecipeHubTab(tab);
}

function showPlannerMessage(text) {
  document.getElementById('planner-message').textContent = text;
}


function isNextWeek() {
  return plannerWeek === 'next';
}

// W następnym tygodniu nie ma czego odhaczać.
function readMealEaten() {
  if (isNextWeek()) return {};
  try {
    const eaten = JSON.parse(localStorage.getItem(MEAL_EATEN_KEY) || '{}');
    return eaten && typeof eaten === 'object' && !Array.isArray(eaten) ? eaten : {};
  } catch {
    return {};
  }
}

function saveMealEaten(eaten) {
  if (isNextWeek()) return;
  localStorage.setItem(MEAL_EATEN_KEY, JSON.stringify(eaten));
}

function readJsonObject(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function readPortions() {
  return readJsonObject(isNextWeek() ? NEXT_PORTIONS_KEY : PORTIONS_KEY);
}

function savePortions(portions) {
  localStorage.setItem(isNextWeek() ? NEXT_PORTIONS_KEY : PORTIONS_KEY, JSON.stringify(portions));
}

function setPortion(day, meal, value) {
  const portions = readPortions();
  const portion = normalizePortion(value);
  if (!portions[day]) portions[day] = {};
  if (portion === 1) {
    delete portions[day][meal];
    if (!Object.keys(portions[day]).length) delete portions[day];
  } else {
    portions[day][meal] = portion;
  }
  savePortions(portions);
}

function readSwaps() {
  return readJsonObject(isNextWeek() ? NEXT_SWAPS_KEY : SWAPS_KEY);
}

function saveSwaps(swaps) {
  localStorage.setItem(isNextWeek() ? NEXT_SWAPS_KEY : SWAPS_KEY, JSON.stringify(swaps));
}

// Zamiany składników jednego posiłku. Nowe danie zaczyna bez zamian.
function setMealSwaps(day, meal, mealSwaps = {}) {
  const swaps = readSwaps();
  if (Object.keys(mealSwaps).length) {
    swaps[day] = { ...swaps[day], [meal]: mealSwaps };
  } else if (swaps[day]) {
    delete swaps[day][meal];
    if (!Object.keys(swaps[day]).length) delete swaps[day];
  } else {
    return;
  }
  saveSwaps(swaps);
}

function readShoppingChecked() {
  const stored = readJsonObject(isNextWeek() ? NEXT_SHOPPING_CHECKED_KEY : SHOPPING_CHECKED_KEY);
  if (stored.weekId !== getPlannerWeekMetadata().id || !stored.items || typeof stored.items !== 'object') return {};
  // Zaznaczenia sprzed łączenia nazw mają dawne klucze.
  return Object.fromEntries(Object.entries(stored.items).map(([key, mark]) => [shoppingKey(key), mark]));
}

function setShoppingChecked(key, isChecked) {
  const items = readShoppingChecked();
  const item = lastShoppingList.items.find(entry => entry.key === key);
  // Zapisujemy całą kupioną ilość, więc do tego, co przed nami, dochodzi to, co już zużyte.
  const used = lastShoppingList.used.get(key)?.totals;
  if (isChecked) items[key] = item ? Object.fromEntries([...item.totals].map(([unit, quantity]) => [unit, quantity + (used?.get(unit) || 0)])) : true;
  else delete items[key];
  localStorage.setItem(isNextWeek() ? NEXT_SHOPPING_CHECKED_KEY : SHOPPING_CHECKED_KEY, JSON.stringify({ weekId: getPlannerWeekMetadata().id, items }));
}

// Tak jak odhaczanie: tylko bieżący tydzień.
function readDayChanges() {
  const { skipped, extras } = isNextWeek() ? {} : readJsonObject(DAY_CHANGES_KEY);
  return { skipped: skipped || {}, extras: extras || {} };
}

function saveDayChanges({ skipped, extras }) {
  if (isNextWeek()) return;
  localStorage.setItem(DAY_CHANGES_KEY, JSON.stringify({ skipped: skipped || {}, extras: extras || {} }));
}

function setDayChange(kind, day, key, value) {
  const changes = readDayChanges();
  const entries = { ...changes[kind][day] };
  if (value) entries[key] = value;
  else delete entries[key];
  if (Object.keys(entries).length) changes[kind][day] = entries;
  else delete changes[kind][day];
  saveDayChanges(changes);
}

function setMealSkipped(day, meal, isSkipped) {
  setMealEaten(day, meal, false);
  setDayChange('skipped', day, meal, isSkipped);
}

// Odhaczenie albo zmiana dania kasuje też ✕.
function setMealEaten(day, meal, isEaten) {
  setDayChange('skipped', day, meal, false);
  const eaten = readMealEaten();
  if (!eaten[day]) eaten[day] = {};
  if (isEaten) {
    eaten[day][meal] = true;
  } else {
    delete eaten[day][meal];
    if (!Object.keys(eaten[day]).length) delete eaten[day];
  }
  saveMealEaten(eaten);
}

function readWeightEntries() {
  try {
    const entries = JSON.parse(localStorage.getItem('planner-weight-entries') || '[]');
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function readCircumferenceEntries() {
  try {
    const entries = JSON.parse(localStorage.getItem('planner-circumference-entries') || '[]');
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

// Notatki dnia (treningi, miesiączka, stres, sen, inne) w postaci { 'RRRR-MM-DD': notatka }.
function readDayNotes() {
  try {
    const notes = JSON.parse(localStorage.getItem('planner-day-notes') || '{}');
    return notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {};
  } catch {
    return {};
  }
}

function getCurrentWeekMonday() {
  const today = new Date();
  const offset = today.getDay() === 0 ? -6 : 1 - today.getDay();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
}

// Poniedziałek tygodnia pokazywanego w planie.
function getPlannerWeekMonday() {
  const monday = getCurrentWeekMonday();
  if (isNextWeek()) monday.setDate(monday.getDate() + 7);
  return monday;
}

function getPlannerDayDate(day) {
  const date = getPlannerWeekMonday();
  date.setDate(date.getDate() + DAYS.indexOf(day));
  return date;
}

function getPlannerWeekMetadata() {
  return getCurrentWeekMetadata(getPlannerWeekMonday());
}

function getCurrentWeekMetadata(monday = getCurrentWeekMonday()) {
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  const weekInfo = getIsoWeek(monday);
  return {
    id: `${weekInfo.year}-W${String(weekInfo.week).padStart(2, '0')}`,
    week: weekInfo.week,
    year: weekInfo.year,
    startDate: getLocalDateKey(monday),
    endDate: getLocalDateKey(sunday)
  };
}

function readWeeklyDraft(key = WEEKLY_DRAFT_KEY) {
  try {
    const draft = JSON.parse(localStorage.getItem(key) || 'null');
    return draft && typeof draft === 'object' ? draft : null;
  } catch {
    return null;
  }
}

function readWeeklyArchives() {
  try {
    const archives = JSON.parse(localStorage.getItem(WEEKLY_ARCHIVE_KEY) || '[]');
    return Array.isArray(archives) ? archives : [];
  } catch {
    return [];
  }
}

function saveWeeklyArchives(archives) {
  localStorage.setItem(WEEKLY_ARCHIVE_KEY, JSON.stringify(archives));
}

function archiveWeek(draft) {
  const archives = readWeeklyArchives().filter(item => item.weekId !== draft.weekId);
  // Pomiary pobierane na nowo, bo szkic mógł zostać zapisany przed ostatnim pomiarem.
  archives.push({
    ...draft,
    ...getWeekMeasurements(draft.startDate, draft.endDate),
    archivedAt: new Date().toISOString()
  });
  archives.sort((first, second) => second.startDate.localeCompare(first.startDate));
  saveWeeklyArchives(archives);
}

// Przygotowany plan staje się bieżącym, gdy zacznie się jego tydzień. Jeśli ten tydzień minął bez otwierania aplikacji, plan trafia do minionych tygodni.
function promoteNextWeek(currentWeek) {
  const next = readWeeklyDraft(NEXT_DRAFT_KEY);
  if (!next?.weekId || next.startDate > currentWeek.startDate) return;
  if (next.weekId !== currentWeek.id) {
    if (weekRecipeNames(next).length) archiveWeek(next);
  } else {
    const draft = readWeeklyDraft();
    if (draft?.weekId !== currentWeek.id || !weekRecipeNames(draft).length) {
      localStorage.setItem(WEEKLY_DRAFT_KEY, JSON.stringify({ ...next, eaten: {}, skipped: {}, extras: (draft?.weekId === currentWeek.id && draft.extras) || {} }));
      const checked = localStorage.getItem(NEXT_SHOPPING_CHECKED_KEY);
      if (checked) localStorage.setItem(SHOPPING_CHECKED_KEY, checked);
    }
  }
  NEXT_WEEK_KEYS.forEach(key => localStorage.removeItem(key));
}

function prepareCurrentWeek() {
  const currentWeek = getCurrentWeekMetadata();
  const activeWeekId = localStorage.getItem(ACTIVE_WEEK_KEY);
  const draft = readWeeklyDraft();

  if (activeWeekId && activeWeekId !== currentWeek.id) {
    if (draft?.weekId === activeWeekId) archiveWeek(draft);
    localStorage.removeItem(WEEKLY_DRAFT_KEY);
    saveMealEaten({});
    saveDayChanges({});
    savePortions({});
    saveSwaps({});
  }

  localStorage.setItem(ACTIVE_WEEK_KEY, currentWeek.id);
  promoteNextWeek(currentWeek);
  const currentDraft = readWeeklyDraft();
  if (currentDraft?.weekId === currentWeek.id) {
    saveMealEaten(currentDraft.eaten || {});
    saveDayChanges(currentDraft);
    savePortions(currentDraft.portions || {});
    saveSwaps(currentDraft.swaps || {});
    return currentDraft;
  }
  if (weeklyPlanReady) {
    saveCurrentWeeklyPlan();
  }
  return null;
}

function getWeekMeasurements(startDate, endDate) {
  const weekStart = new Date(`${startDate}T00:00:00`);
  const weekEnd = new Date(`${endDate}T23:59:59.999`);
  const inWeek = entry => {
    const date = getWeightEntryDate(entry);
    return date >= weekStart && date <= weekEnd;
  };
  const dayNotes = Object.fromEntries(Object.entries(readDayNotes())
    .filter(([dateKey]) => dateKey >= startDate && dateKey <= endDate));
  return {
    weightEntries: readWeightEntries().filter(inWeek),
    circumferenceEntries: readCircumferenceEntries().filter(inWeek),
    dayNotes
  };
}

function renderArchivedWeek(archive) {
  const content = document.getElementById('past-week');
  content.replaceChildren();

  const mealLabels = MEAL_LABELS;
  const emptyDays = [];
  DAYS.forEach((day, dayIndex) => {
    const date = new Date(`${archive.startDate}T00:00:00`);
    date.setDate(date.getDate() + dayIndex);
    const dayMeals = archive.meals?.[day] || {};
    const dayEaten = archive.eaten?.[day] || {};
    const daySkipped = archive.skipped?.[day] || {};
    const extras = archive.extras?.[day];
    const dayExtras = Object.values(extras || {});
    const slots = MEAL_TYPES.filter(meal => dayMeals[meal] || isMealReplaced(extras, meal));
    const eatenCount = slots.filter(meal => isMealEaten(meal, dayEaten, extras)).length;
    const added = dayExtras.filter(extra => !extra.meal).length;
    const dayNote = describeDayNote(archive.dayNotes?.[getLocalDateKey(date)]);
    const hasMeals = slots.length > 0 || dayExtras.length > 0;
    if (!hasMeals) emptyDays.push(day.toLowerCase());
    if (!hasMeals && !dayNote) return;
    const details = document.createElement('details');
    details.className = 'archived-day';
    const daySummary = document.createElement('summary');
    daySummary.innerHTML = dayNameHtml(getLocalDateKey(date));
    daySummary.append(` | ${hasMeals ? `Posiłki: ${eatenCount} z ${slots.length} ✓` : 'bez zapisanych posiłków'}${added ? ` | Dodatkowo: ${added}` : ''}`);
    details.appendChild(daySummary);

    const dayContent = document.createElement('div');
    dayContent.className = 'archived-day-details';
    if (dayNote) {
      const noteOutput = document.createElement('div');
      noteOutput.className = 'archived-day-note';
      noteOutput.textContent = dayNote;
      dayContent.appendChild(noteOutput);
    }

    MEAL_TYPES.forEach(meal => {
      const recipe = applySwaps(dayMeals[meal], archive.swaps?.[day]?.[meal]);
      if (!recipe) return;
      const mealOutput = document.createElement('p');
      mealOutput.className = 'archived-meal';
      const label = document.createElement('strong');
      label.textContent = `${mealLabels[meal]}: `;
      mealOutput.appendChild(label);
      const portion = getPortion(archive.portions, day, meal);
      const calories = Number(recipe.calories);
      mealOutput.append(`${recipe.name}${portion !== 1 ? ` ×${formatPortion(portion)}` : ''}${Number.isFinite(calories) ? ` | ${Math.round(calories * portion)} kcal` : ''}${isMealReplaced(extras, meal) ? ' | zamienione' : dayEaten[meal] ? ' | ✓' : daySkipped[meal] ? ' | ✕' : ''}${recipe.swapped ? ` | zmieniony składnik: ${recipe.swapped.join(', ')}` : ''}`);
      if (recipe.description) mealOutput.append(document.createElement('br'), recipe.description);
      dayContent.appendChild(mealOutput);
    });

    dayExtras.forEach(extra => {
      const output = document.createElement('p');
      output.className = 'archived-meal';
      const label = document.createElement('strong');
      label.textContent = `${MEAL_LABELS[extra.meal] || 'Dodatkowo'} (spoza bazy): `;
      output.append(label, `${describeExtra(extra)}${isExtraEaten(extra) ? ' | ✓' : ''}`);
      dayContent.appendChild(output);
    });

    details.appendChild(dayContent);
    content.appendChild(details);
  });

  // Dni bez danych nie dostają pustych wierszy, tylko jeden komunikat.
  if (emptyDays.length) {
    const message = document.createElement('p');
    message.className = 'past-week-empty';
    message.textContent = emptyDays.length === DAYS.length
      ? 'Z tego tygodnia nie ma zapisanego planu. Aplikacja pokazuje tylko to, co zostało w niej zapisane.'
      : `Bez zapisanych posiłków: ${emptyDays.join(', ')}.`;
    if (emptyDays.length === DAYS.length) content.prepend(message);
    else content.appendChild(message);
  }

  // Pomiary są teraz w osobnej aplikacji - pokazujemy je tylko w starych tygodniach, które je zawierają.
  const appendMeasurements = (title, lines) => {
    if (!lines.length) return;
    const heading = document.createElement('strong');
    heading.textContent = title;
    const list = document.createElement('ul');
    list.className = 'archived-weight-list';
    lines.forEach(line => {
      const item = document.createElement('li');
      item.textContent = line;
      list.appendChild(item);
    });
    content.append(heading, list);
  };

  const weightLines = (archive.weightEntries || [])
    .map(entry => `${getWeightEntryDate(entry).toLocaleString('pl-PL')} | ${Number(entry.value).toFixed(1)} kg`);
  // Ubytek liczony z pełnej historii pomiarów, bo archiwum ma tylko wpisy z tego tygodnia.
  const lossSummary = summarizeWeightLoss(readWeightEntries());
  const weekLoss = lossSummary?.weeks.find(week => week.startDate === archive.startDate);
  if (weekLoss) {
    weightLines.push(`Od poprzedniego tygodnia z pomiarem: ${formatWeightLoss(weekLoss.loss)} | od wpisu początkowego: ${formatWeightLoss(roundChange(lossSummary.start.value - weekLoss.value))}`);
  }
  appendMeasurements('Pomiary wagi', weightLines);
  appendMeasurements('Pomiary obwodów', (archive.circumferenceEntries || []).map(entry => {
    const values = CIRCUMFERENCE_FIELDS
      .filter(({ field }) => measurementValue(entry, field) !== null)
      .map(({ field, label }) => `${label}: ${measurementValue(entry, field).toFixed(1)} cm`);
    return `${getWeightEntryDate(entry).toLocaleString('pl-PL')} | ${values.join(' | ')}`;
  }));
}

// Minione tygodnie od najnowszego, najdalej do tygodnia 0. Starsze zostają zapisane.
function pastWeeks() {
  const current = getCurrentWeekMetadata().startDate;
  return readWeeklyArchives()
    .filter(week => week.startDate < current && week.startDate >= (dietStartWeek() || ''))
    .sort((first, second) => second.startDate.localeCompare(first.startDate));
}

const shownPastWeek = () => (pastWeek && pastWeeks().find(week => week.weekId === pastWeek)) || null;

// Strzałki nad planem: następny tydzień (-1), bieżący (0), minione (1, 2…).
function movePlannerWeek(step) {
  checkForWeekRollover();
  const weeks = pastWeeks();
  const shown = isNextWeek() ? -1 : weeks.findIndex(week => week.weekId === pastWeek) + 1;
  const target = step === 'today' ? 0 : Math.min(weeks.length, Math.max(-1, shown + (step === 'prev' ? 1 : -1)));
  pastWeek = target > 0 ? weeks[target - 1].weekId : null;
  switchPlannerWeek(target < 0 ? 'next' : 'current');
  showPlannerMessage('');
  renderWeekView();
}

// Plan do edycji albo podgląd minionego tygodnia, razem z podsumowaniem i napisami.
function renderWeekView() {
  const past = shownPastWeek();
  if (!past) pastWeek = null;
  document.getElementById('plan-output').hidden = Boolean(past);
  document.getElementById('past-week').hidden = !past;
  document.querySelector('.toolbar-actions').hidden = Boolean(past);
  document.querySelector('.daily-recipe-card').hidden = Boolean(past);
  if (past) renderArchivedWeek(past);
  renderWeekLabels();
  renderWeekSummary(lastSelectedByDay, readMealEaten(), readPortions());
}

function checkForWeekRollover() {
  const currentWeek = getCurrentWeekMetadata();
  if (localStorage.getItem(ACTIVE_WEEK_KEY) === currentWeek.id) {
    if (summaryDate !== getLocalDateKey(new Date())) renderDayCalories(lastSelectedByDay); // minęła północ
    return;
  }

  weeklyPlanReady = false;
  plannerWeek = 'current';
  pastWeek = null;
  const draft = prepareCurrentWeek();
  showWeekPlan(draft);
  renderRecipeDrawer();
  showPlannerMessage(`Rozpoczął się nowy tydzień. Poprzedni plan znajdziesz pod przyciskiem „Poprzedni”.${weekRecipeNames(draft).length ? ' Wczytano przygotowany plan.' : ''}`);
}

// Pokazuje dane zapisane w przeglądarce poza tą stroną (synchronizacja, druga karta). Tydzień i rozwinięte dni zostają.
function reloadPlannerFromStorage() {
  const shownWeek = plannerWeek;
  const activeDay = getActivePlannerDay();
  const openDays = new Set([...document.querySelectorAll('.day-box:not(.is-hidden)')].map(dayBox => dayBox.dataset.day));
  weeklyPlanReady = false;
  plannerWeek = 'current';
  let draft = prepareCurrentWeek();
  if (shownWeek === 'next') {
    plannerWeek = 'next';
    const saved = readWeeklyDraft(NEXT_DRAFT_KEY);
    draft = saved?.weekId === getPlannerWeekMetadata().id ? saved : null;
    savePortions(draft?.portions || {});
    saveSwaps(draft?.swaps || {});
  }
  showWeekPlan(draft);
  document.querySelectorAll('.day-box').forEach(dayBox => setDayHidden(dayBox, !openDays.has(dayBox.dataset.day)));
  setActivePlannerDay(activeDay);
  renderDailyRecipeDetails(lastSelectedByDay);
  renderRecipeDrawer();
  renderIngredientSuggestions();
}

// Rysuje od nowa plan z podanego szkicu (null = pusty tydzień).
function showWeekPlan(draft) {
  document.getElementById('plan-output').replaceChildren();
  renderMealSelectors(readRecipes());
  restoreWeeklyPlanSelections(draft);
  showOnlyCurrentDay();
  weeklyPlanReady = true;
  buildPlanAndShoppingList();
  renderWeekView();
  renderReminders();
}

function switchPlannerWeek(week) {
  checkForWeekRollover();
  if (week === plannerWeek) return;
  saveCurrentWeeklyPlan();
  weeklyPlanReady = false;
  plannerWeek = week;
  const saved = readWeeklyDraft(isNextWeek() ? NEXT_DRAFT_KEY : WEEKLY_DRAFT_KEY);
  const draft = saved?.weekId === getPlannerWeekMetadata().id ? saved : null;
  savePortions(draft?.portions || {});
  saveSwaps(draft?.swaps || {});
  showPlannerMessage('');
  showWeekPlan(draft);
}

// Napisy zależne od tygodnia pokazywanego w planie.
function renderWeekLabels() {
  const next = isNextWeek();
  const week = getPlannerWeekMetadata();
  const setText = (id, text) => { document.getElementById(id).textContent = text; };
  const past = shownPastWeek();
  const shown = (past || week).startDate;
  setText('weekly-plan-period', dietWeekName(shown));
  setText('shopping-list-title', `Lista zakupów · ${weekDates(week.startDate)}`);
  // Ten sam zapis co „Podsumowanie dnia: poniedziałek, 28.12”. \u2060: daty nie łamią się na telefonie.
  setText('week-summary-title', `Podsumowanie ${next ? 'następnego tygodnia' : 'tygodnia'}: ${dietWeekName(shown, 'tydzień').replace('–', '\u2060–\u2060')}`);
  setText('week-meals-label', next ? 'Posiłki w planie' : 'Posiłki ✓');
  setText('week-calories-label', next ? 'Kalorie w planie' : 'Kalorie ✓');
  setText('recipe-plan-label', next ? 'Dodaj do planu następnego tygodnia' : 'Dodaj do planu');
  document.getElementById('plan-output').classList.toggle('is-next-week', next);
  // W następnym tygodniu nie ma znaczków, więc „przede mną” to po prostu cały tydzień.
  const ahead = document.querySelector('#shopping-list-scope option[value="ahead"]');
  ahead.disabled = ahead.hidden = next;
  const note = document.getElementById('week-note');
  note.hidden = !past && !next;
  note.textContent = past ? 'Miniony tydzień, tylko podgląd.' : next ? 'Planujesz następny tydzień.' : '';
  const weeks = pastWeeks();
  document.getElementById('planner-week-prev').disabled = past ? past.weekId === weeks[weeks.length - 1].weekId : !next && !weeks.length;
  document.getElementById('planner-week-today').disabled = !past && !next;
  document.getElementById('planner-week-next').disabled = next;
}

function renderIngredientSuggestions() {
  const datalist = document.getElementById('ingredient-suggestions');
  if (!datalist) return;
  const names = new Map();
  readRecipes().forEach(recipe => {
    (recipe.ingredients || []).forEach(item => {
      const name = canonicalIngredientName(item.name);
      if (name && !names.has(ingredientKey(name))) names.set(ingredientKey(name), name);
    });
  });
  datalist.replaceChildren(...[...names.values()]
    .sort((first, second) => first.localeCompare(second, 'pl'))
    .map(name => {
      const option = document.createElement('option');
      option.value = name;
      return option;
    }));
}

let lastShoppingList = { groups: [], items: [], used: new Map(), unmarked: 0 }; // used i unmarked: tylko w zakresie „To, co przede mną”

function generateShoppingList(selectedByDay, portions = readPortions()) {
  const scope = document.getElementById('shopping-list-scope').value;
  const isAhead = scope === 'ahead';
  const selectedDays = isAhead || scope === 'week' ? DAYS : [scope];
  const { ahead, used } = isAhead ? splitMealsByMark(selectedByDay, { eaten: readMealEaten(), ...readDayChanges() }) : { ahead: selectedByDay, used: {} };
  const { items } = buildShoppingItems(ahead, selectedDays, portions);
  const today = getLocalDateKey(new Date());
  lastShoppingList = {
    groups: groupShoppingItems(items),
    items,
    used: new Map(buildShoppingItems(used, DAYS, portions).items.map(item => [item.key, item])),
    unmarked: isAhead ? DAYS.filter(day => getLocalDateKey(getPlannerDayDate(day)) < today).reduce((sum, day) => sum + Object.keys(ahead[day] || {}).length, 0) : 0
  };
  const checked = readShoppingMarks();
  const shoppingList = document.getElementById('shopping-list');
  shoppingList.replaceChildren();

  if (!items.length) {
    const emptyItem = document.createElement('li');
    emptyItem.className = 'muted';
    emptyItem.textContent = isAhead && Object.values(selectedByDay).some(meals => Object.values(meals).some(Boolean))
      ? 'Nic już nie trzeba kupować: każdy posiłek ma ✓ albo ✕.'
      : isAhead || scope === 'week' ? 'Wybierz przepisy w planie, aby wygenerować listę.'
      : `Brak wybranych przepisów dla dnia: ${scope}.`;
    shoppingList.appendChild(emptyItem);
  } else {
    lastShoppingList.groups.forEach(group => {
      const heading = document.createElement('li');
      heading.className = 'shopping-category';
      heading.textContent = group.category;
      shoppingList.appendChild(heading);
      group.items.forEach(item => {
        const listItem = document.createElement('li');
        listItem.className = 'shopping-item';
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'shopping-item-checkbox';
        checkbox.dataset.key = item.key;
        checkbox.checked = isShoppingItemBought(item, checked[item.key]);
        const text = document.createElement('span');
        text.textContent = formatShoppingItem(item) + describeBoughtAmount(item, checked[item.key]);
        label.append(checkbox, text);
        listItem.appendChild(label);
        listItem.classList.toggle('is-checked', checkbox.checked);
        shoppingList.appendChild(listItem);
      });
    });
  }

  renderShoppingSummary();
}

// Kupione ilości w pokazanym zakresie: bez tego, co już zużyte.
function readShoppingMarks() {
  return Object.fromEntries(Object.entries(readShoppingChecked()).map(([key, mark]) => [key, remainingBought(mark, lastShoppingList.used.get(key))]));
}

function renderShoppingSummary() {
  const { items, unmarked } = lastShoppingList;
  const checked = readShoppingMarks();
  const boughtCount = items.filter(item => isShoppingItemBought(item, checked[item.key])).length;
  const invalidAmountCount = items.reduce((total, item) => total + item.invalidAmountCount, 0);
  document.getElementById('shopping-list-summary').textContent = items.length
    ? `Kupione: ${boughtCount} z ${items.length}.${invalidAmountCount ? ` Składniki bez poprawnej miary: ${invalidAmountCount}.` : ''}${unmarked ? ` Minione posiłki bez ✓ i ✕: ${unmarked}, dlatego są na liście.` : ''}`
    : '';
}

// readRecipes() zwraca świeżo sparsowaną kopię, więc nie trzeba jej dodatkowo klonować.
// Przy powtórzonej nazwie wygrywa pierwszy przepis (jak w find).
function recipesByName(recipes) {
  const byName = new Map();
  recipes.forEach(recipe => {
    if (!byName.has(recipe.name)) byName.set(recipe.name, recipe);
  });
  return byName;
}

function createCurrentWeekSnapshot(recipes = readRecipes()) {
  const week = getPlannerWeekMetadata();
  const byName = recipesByName(recipes);
  const meals = {};
  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    if (!select.value) return;
    const recipe = byName.get(select.value);
    if (!meals[select.dataset.day]) meals[select.dataset.day] = {};
    meals[select.dataset.day][select.dataset.meal] = recipe || { name: select.value };
  });

  const { weightEntries, circumferenceEntries, dayNotes } = getWeekMeasurements(week.startDate, week.endDate);

  return {
    weekId: week.id,
    week: week.week,
    year: week.year,
    startDate: week.startDate,
    endDate: week.endDate,
    savedAt: new Date().toISOString(),
    meals,
    portions: readPortions(),
    swaps: readSwaps(),
    eaten: readMealEaten(),
    ...readDayChanges(),
    weightEntries,
    circumferenceEntries,
    dayNotes
  };
}

function weekPlanContent({ meals, portions, swaps, eaten, skipped, extras }) {
  return JSON.stringify(DAYS.map(day => [
    MEAL_TYPES.map(meal => [meals?.[day]?.[meal]?.name, portions?.[day]?.[meal], swaps?.[day]?.[meal], eaten?.[day]?.[meal], skipped?.[day]?.[meal]]),
    Object.entries(extras?.[day] || {}).map(([id, { name, calories, portion, meal, eaten: isEaten }]) => [id, name, calories, portion, meal, isEaten]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  ]));
}

function saveCurrentWeeklyPlan(recipes) {
  // Tuż po północy z niedzieli na poniedziałek plan na ekranie jest jeszcze ze starego tygodnia - najpierw checkForWeekRollover.
  if (!weeklyPlanReady || localStorage.getItem(ACTIVE_WEEK_KEY) !== getCurrentWeekMetadata().id) return;
  const key = isNextWeek() ? NEXT_DRAFT_KEY : WEEKLY_DRAFT_KEY;
  const snapshot = createCurrentWeekSnapshot(recipes);
  const previous = readWeeklyDraft(key);
  // savedAt = ostatnia prawdziwa zmiana planu, a nie samo otwarcie strony. Po niej synchronizacja poznaje nowszą wersję.
  if (previous?.savedAt && previous.weekId === snapshot.weekId && weekPlanContent(previous) === weekPlanContent(snapshot)) snapshot.savedAt = previous.savedAt;
  localStorage.setItem(key, JSON.stringify(snapshot));
  renderReminders(); // send-reminder.js
}

function restoreWeeklyPlanSelections(draft) {
  if (!draft?.meals) return;
  DAYS.forEach(day => {
    MEAL_TYPES.forEach(meal => {
      const recipeName = draft.meals[day]?.[meal]?.name;
      const select = document.querySelector(`select[data-day="${day}"][data-meal="${meal}"]`);
      if (select && recipeName && Array.from(select.options).some(option => option.value === recipeName)) {
        select.value = recipeName;
      }
    });
  });
}

function openMealReplacementDialog(day, meal) {
  const target = document.querySelector(`select[data-day="${day}"][data-meal="${meal}"]`);
  const dialog = document.getElementById('meal-replace-dialog');
  const list = document.getElementById('meal-replacement-list');
  const currentName = target?.value || '';
  const mealLabels = MEAL_LABELS;
  const recipes = readRecipes()
    .filter(recipe => recipe.name !== currentName)
    .map(recipe => ({
      recipe,
      recommended: recipe.type === meal || (meal === 'lunch' && recipe.type === 'śniadanie')
    }))
    .sort((first, second) => Number(second.recommended) - Number(first.recommended) || first.recipe.name.localeCompare(second.recipe.name, 'pl'));

  document.getElementById('meal-replace-current').textContent = currentName
    ? `${mealLabels[meal]}: ${currentName}`
    : `${mealLabels[meal]}: wybierz przepis`;
  document.getElementById('meal-replace-search').value = '';
  list.replaceChildren();

  if (!recipes.length) {
    const empty = document.createElement('p');
    empty.className = 'meal-replacement-empty';
    empty.textContent = 'Brak innych przepisów do wyboru.';
    list.appendChild(empty);
  } else {
    recipes.forEach(({ recipe, recommended }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `meal-replacement-option${recommended ? ' is-recommended' : ''}`;
      const name = document.createElement('strong');
      name.textContent = recipe.name;
      const meta = document.createElement('small');
      meta.textContent = `${recipeTypeLabel(recipe.type)} | ${Number(recipe.calories) || 0} kcal${recommended ? ' | pasuje do posiłku' : ''}`;
      button.append(name, meta);
      button.dataset.search = foldPolish([recipe.name, ...(recipe.ingredients || []).map(item => item.name)].join(' '));
      button.addEventListener('click', () => {
        if (target) {
          target.value = recipe.name;
          target.dispatchEvent(new Event('change', { bubbles: true }));
        }
        dialog.close();
        showPlannerMessage(`${mealLabels[meal]} w dniu ${day}: wybrano „${recipe.name}”.`);
      });
      list.appendChild(button);
    });
  }

  dialog.showModal();
  document.getElementById('meal-replace-search').focus();
}

// Filtruje listę „Zamień danie” po nazwie przepisu i składnikach.
function filterMealReplacements() {
  const needle = foldPolish(document.getElementById('meal-replace-search').value).trim();
  const buttons = [...document.querySelectorAll('#meal-replacement-list .meal-replacement-option')];
  buttons.forEach(button => { button.hidden = Boolean(needle) && !button.dataset.search.includes(needle); });
  let empty = document.getElementById('meal-replacement-no-match');
  const nothing = buttons.length > 0 && buttons.every(button => button.hidden);
  if (nothing && !empty) {
    empty = document.createElement('p');
    empty.id = 'meal-replacement-no-match';
    empty.className = 'meal-replacement-empty';
    empty.textContent = 'Brak przepisów pasujących do wyszukiwania.';
    document.getElementById('meal-replacement-list').appendChild(empty);
  } else if (!nothing && empty) {
    empty.remove();
  }
}

function renderDailyRecipeDetails(selectedByDay, portions = readPortions()) {
  const daySelect = document.getElementById('daily-recipe-day');
  const list = document.getElementById('daily-recipe-list');
  if (!daySelect || !list) return;

  const day = daySelect.value;
  const date = getPlannerDayDate(day);
  document.getElementById('daily-recipe-date').textContent = date.toLocaleDateString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const dailyRecipes = MEAL_TYPES
    .map(meal => ({ meal, recipe: selectedByDay[day]?.[meal] }))
    .filter(item => item.recipe);

  // Po zamianie składnika otwarte dania mają zostać otwarte.
  const openRecipes = new Set([...list.querySelectorAll('details[open]')].map(details => details.dataset.recipe));
  list.replaceChildren();
  if (!dailyRecipes.length) {
    const empty = document.createElement('p');
    empty.className = 'daily-recipe-empty';
    empty.textContent = `Brak wybranych przepisów dla dnia: ${day}.`;
    list.appendChild(empty);
    return;
  }

  const { skipped, extras } = readDayChanges();
  const eaten = readMealEaten();
  dailyRecipes.forEach(({ meal, recipe }) => {
    // Zjedzone zamiast niego coś spoza bazy też znaczy, że tego dania nie było.
    const isSkipped = Boolean(skipped[day]?.[meal]) || isMealReplaced(extras[day], meal);
    const factor = getPortion(portions, day, meal);
    const nutrition = recipeNutrition(recipe, factor);
    const details = document.createElement('details');
    details.className = `daily-recipe-item ${isSkipped ? 'is-skipped' : ''}`;
    details.dataset.recipe = `${date.getTime()}|${meal}|${recipe.name}`;
    details.open = openRecipes.has(details.dataset.recipe);
    const about = recipe.approximate ? 'ok. ' : '';
    const summary = document.createElement('summary');
    summary.textContent = `${MEAL_LABELS[meal]} | ${recipe.name}${factor !== 1 ? ` ×${formatPortion(factor)}` : ''} `;
    const kcal = document.createElement('span');
    kcal.className = 'keep-together';
    kcal.textContent = `| ${about}${Math.round(nutrition.calories)} kcal`;
    summary.append(kcal);
    const isEaten = !isSkipped && Boolean(eaten[day]?.[meal]);
    if (isSkipped || isEaten) {
      const mark = document.createElement('span');
      mark.className = isEaten ? 'recipe-eaten' : 'recipe-skipped';
      mark.textContent = isEaten ? '✓' : '✕';
      mark.title = isEaten ? 'Zjedzone' : 'Tego dania nie było';
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', mark.title);
      summary.append(' ', mark);
    }
    details.appendChild(summary);

    const content = document.createElement('div');
    content.className = 'daily-recipe-details';
    if (hasMacros(recipe)) {
      const macros = document.createElement('p');
      macros.className = 'recipe-macros';
      macros.textContent = `Makro: ${about}${formatMacros(nutrition)}`;
      content.appendChild(macros);
    }
    const { description: preparation, measures } = splitHouseholdMeasures(recipe.description);
    const description = document.createElement('p');
    description.className = 'recipe-description';
    description.textContent = preparation || 'Brak opisu przepisu.';
    content.appendChild(description);

    const ingredientsTitle = document.createElement('strong');
    ingredientsTitle.textContent = factor !== 1 ? `Składniki (×${formatPortion(factor)})` : 'Składniki';
    content.appendChild(ingredientsTitle);
    const ingredients = document.createElement('ul');
    (recipe.ingredients || []).forEach(item => {
      const listItem = document.createElement('li');
      const line = document.createElement(item.swappedFrom ? 'strong' : 'span');
      line.textContent = formatIngredientLine(item, factor, measures);
      listItem.appendChild(line);
      appendSwapAction(listItem, { day, meal, recipe, item });
      ingredients.appendChild(listItem);
    });
    if (!ingredients.children.length) {
      const listItem = document.createElement('li');
      listItem.textContent = 'Brak składników.';
      ingredients.appendChild(listItem);
    }
    content.appendChild(ingredients);

    if (recipe.unknownNutrition) {
      const note = document.createElement('p');
      note.textContent = 'Nie znam wartości zamiennika, więc jego kalorie i makro są takie jak w oryginale.';
      content.appendChild(note);
    }

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'collapse-btn daily-recipe-open';
    openButton.textContent = 'Otwórz przepis';
    openButton.addEventListener('click', () => {
      const current = readRecipes().find(item => sameRecipeName(item, recipe)) || recipe;
      openRecipePreview(current, { saved: collectRecipeRows().find(row => sameRecipeName(row.recipe, current))?.saved });
    });
    content.appendChild(openButton);
    details.appendChild(content);
    list.appendChild(details);
  });
}

// Dopisek w planie, że danie ma zmieniony składnik.
function renderSwapNotes(selectedByDay, portions) {
  document.querySelectorAll('.meal-swap-note').forEach(note => {
    const { day, meal } = note.dataset;
    const recipe = selectedByDay[day]?.[meal];
    note.hidden = !recipe?.swapped;
    if (note.hidden) return;
    const calories = Math.round(recipeNutrition(recipe, getPortion(portions, day, meal)).calories);
    note.textContent = `Zmieniony składnik: ${recipe.swapped.join(', ')} · ${recipe.approximate ? 'ok. ' : ''}${calories} kcal`;
  });
}

// ---------- Zamiana składnika ----------

function appendSwapAction(listItem, { day, meal, recipe, item }) {
  const original = item.swappedFrom || item.name;
  if (!item.swappedFrom && !substitutesFor(original, recipe, readCustomSubstitutes(original)).length) return;
  if (item.swappedFrom) listItem.append(` (zamiast: ${original})`);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = item.swappedFrom ? 'ingredient-action undo' : 'ingredient-action';
  button.textContent = item.swappedFrom ? 'cofnij' : 'zamień';
  button.setAttribute('aria-label', `${item.swappedFrom ? 'Cofnij zamianę składnika' : 'Zamień składnik'}: ${original}`);
  button.addEventListener('click', () => {
    if (item.swappedFrom) swapIngredient(day, meal, original, null);
    else openIngredientSwapDialog(day, meal, recipe.name, item);
  });
  listItem.append(' ', button);
}

function readCustomSubstitutes(name) {
  const list = readJsonObject(CUSTOM_SUBSTITUTES_KEY)[shoppingKey(name)];
  return Array.isArray(list) ? list.filter(item => typeof item?.name === 'string') : [];
}

function saveCustomSubstitutes(name, list) {
  const all = readJsonObject(CUSTOM_SUBSTITUTES_KEY);
  if (list.length) all[shoppingKey(name)] = list;
  else delete all[shoppingKey(name)];
  localStorage.setItem(CUSTOM_SUBSTITUTES_KEY, JSON.stringify(all));
}

// substitute = null przywraca oryginał.
function swapIngredient(day, meal, original, substitute) {
  const mealSwaps = { ...readSwaps()[day]?.[meal] };
  if (substitute) mealSwaps[shoppingKey(original)] = { name: substitute.name, nutrition: substitute.nutrition || null };
  else delete mealSwaps[shoppingKey(original)];
  setMealSwaps(day, meal, mealSwaps);
  buildPlanAndShoppingList();
  showPlannerMessage(substitute ? `${day}, ${MEAL_LABELS[meal]}: ${original} → ${substitute.name}. Lista zakupów jest już zmieniona.` : `${day}, ${MEAL_LABELS[meal]}: przywrócono składnik ${original}.`);
}

let ingredientSwapTarget = null;

function openIngredientSwapDialog(day, meal, recipeName, item) {
  const recipe = readRecipes().find(entry => sameRecipeName(entry, recipeName));
  ingredientSwapTarget = { day, meal, recipe, item };
  document.getElementById('ingredient-swap-title').textContent = `Zamień składnik: ${item.name}`;
  document.getElementById('ingredient-swap-form').reset();
  document.getElementById('ingredient-swap-other').open = false;
  document.getElementById('ingredient-swap-feedback').textContent = '';
  renderIngredientSwapOptions();
  document.getElementById('ingredient-swap-dialog').showModal();
}

function renderIngredientSwapOptions() {
  const { day, meal, recipe, item } = ingredientSwapTarget;
  const factor = getPortion(readPortions(), day, meal);
  const onList = new Set(lastShoppingList.items.map(entry => entry.key));
  const custom = readCustomSubstitutes(item.name);
  const options = substitutesFor(item.name, recipe, custom)
    .map(option => ({ ...option, onList: onList.has(shoppingKey(option.name)) }))
    .sort((first, second) => Number(second.onList) - Number(first.onList));
  document.getElementById('ingredient-swap-list').replaceChildren(...options.map(option => {
    const row = document.createElement('div');
    row.className = 'ingredient-swap-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'meal-replacement-option';
    const name = document.createElement('strong');
    name.textContent = option.name;
    const change = substituteChange(item, option);
    const calories = change ? Math.round(change[0] * factor) : null;
    const meta = document.createElement('small');
    meta.textContent = [
      calories === null ? 'brak danych o kaloriach' : Math.abs(calories) < 3 ? 'tyle samo kcal' : `ok. ${calories > 0 ? '+' : '−'}${Math.abs(calories)} kcal`,
      ...(option.onList ? ['jest na liście zakupów'] : [])
    ].join(' · ');
    button.append(name, meta);
    button.addEventListener('click', () => {
      document.getElementById('ingredient-swap-dialog').close();
      swapIngredient(day, meal, item.name, option);
    });
    row.append(button);
    if (option.custom) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'ingredient-action';
      remove.textContent = 'usuń';
      remove.setAttribute('aria-label', `Usuń z propozycji: ${option.name}`);
      remove.addEventListener('click', () => {
        saveCustomSubstitutes(item.name, custom.filter(entry => entry.name !== option.name));
        renderIngredientSwapOptions();
      });
      row.append(remove);
    }
    return row;
  }));
}

// Własny zamiennik: zapamiętany jako propozycja na przyszłość.
function submitCustomSubstitute(event) {
  event.preventDefault();
  const { day, meal, item } = ingredientSwapTarget;
  const { elements } = event.currentTarget;
  const feedback = document.getElementById('ingredient-swap-feedback');
  const name = elements.name.value.trim().replace(/\s+/g, ' ');
  if (!name || shoppingKey(name) === shoppingKey(item.name)) {
    feedback.textContent = 'Wpisz nazwę innego produktu.';
    return;
  }
  if (isMilkWithoutFat(name)) {
    feedback.textContent = 'Podaj procent tłuszczu, np. „mleko 2%”.';
    return;
  }
  const values = ['calories', 'protein', 'fat', 'carbs'].map(field => elements[field].value.trim());
  if (values.some(Boolean) && !values.every(Boolean)) {
    feedback.textContent = 'Podaj wszystkie cztery wartości albo zostaw je puste.';
    return;
  }
  const substitute = { name, nutrition: values.every(Boolean) ? values.map(Number) : null };
  saveCustomSubstitutes(item.name, [substitute, ...readCustomSubstitutes(item.name).filter(entry => shoppingKey(entry.name) !== shoppingKey(name))]);
  document.getElementById('ingredient-swap-dialog').close();
  swapIngredient(day, meal, item.name, { ...substitute, nutrition: substitute.nutrition || ingredientNutrition(name) });
}

function syncMealEatenCheckboxes() {
  const eaten = readMealEaten();
  const { skipped } = readDayChanges();
  document.querySelectorAll('.meal-eaten-checkbox').forEach(checkbox => {
    const select = document.querySelector(`select[data-day="${checkbox.dataset.day}"][data-meal="${checkbox.dataset.meal}"]`);
    const hasRecipe = Boolean(select?.value);
    checkbox.disabled = !hasRecipe;
    checkbox.checked = hasRecipe && Boolean(eaten[checkbox.dataset.day]?.[checkbox.dataset.meal]);
    const entry = checkbox.closest('.meal-entry');
    const isSkipped = hasRecipe && !checkbox.checked && Boolean(skipped[checkbox.dataset.day]?.[checkbox.dataset.meal]);
    entry.classList.toggle('is-eaten', checkbox.checked);
    entry.classList.toggle('is-skipped', isSkipped);
    const skipButton = entry.querySelector('.meal-skip-btn');
    skipButton.disabled = !hasRecipe;
    skipButton.setAttribute('aria-pressed', String(isSkipped));
  });
}

// ---------- Jedzenie spoza bazy przepisów ----------

function describeExtra(extra) {
  const portion = normalizePortion(extra.portion ?? 1);
  return `${extra.name}${portion !== 1 ? ` ×${formatPortion(portion)}` : ''} | ${Number.isFinite(extra.calories) ? `${Math.round(extraCalories(extra))} kcal` : 'kalorie nieznane'}`;
}

function portionOptionsHtml(portion) {
  const values = PORTION_OPTIONS.includes(portion) ? PORTION_OPTIONS : [...PORTION_OPTIONS, portion].sort((a, b) => a - b);
  return values.map(value => `<option value="${value}"${value === portion ? ' selected' : ''}>×${formatPortion(value)}</option>`).join('');
}

// Zmiana jednego pola; undefined usuwa pole (domyślna porcja, odhaczone).
function updateExtra(day, id, changes) {
  const extra = readDayChanges().extras[day]?.[id];
  if (!extra) return;
  setDayChange('extras', day, id, Object.fromEntries(Object.entries({ ...extra, ...changes }).filter(([, value]) => value !== undefined)));
  buildPlanAndShoppingList();
}

// Ten sam układ co przy daniu z bazy: nazwa, porcja, ✓ i przyciski.
function extraRow(tag, day, id, extra) {
  const row = document.createElement(tag);
  row.className = `extra-entry meal-selection-row ${isExtraEaten(extra) ? 'is-eaten' : ''}`;
  const name = escapeHtml(extra.name);
  const kcal = Number.isFinite(extra.calories) ? `${Math.round(extra.calories)} kcal` : 'kalorie nieznane';
  row.innerHTML = `
    <span class="extra-name">${name} · ${kcal}</span>
    <div class="meal-mini-actions">
      <select class="meal-portion-select" data-extra="portion" title="Liczba porcji" aria-label="Porcje: ${name} (${day})">${portionOptionsHtml(normalizePortion(extra.portion ?? 1))}</select>
      <label class="meal-eaten-toggle" title="Odhacz posiłek"><input type="checkbox" data-extra="eaten" aria-label="Odhacz: ${name} (${day})" ${isExtraEaten(extra) ? 'checked' : ''} /></label>
      <button type="button" class="extra-remove-btn" data-extra="remove" title="Usuń" aria-label="Usuń: ${name} (${day})">✕</button>
      <button type="button" class="extra-edit-btn" data-extra="edit" title="Zmień" aria-label="Zmień: ${name} (${day})">⇄</button>
    </div>`;
  const on = (action, type, handler) => {
    const element = row.querySelector(`[data-extra="${action}"]`);
    element.dataset.extraId = id;
    element.addEventListener(type, () => { setActivePlannerDay(day); handler(element); });
  };
  on('portion', 'change', select => { const portion = normalizePortion(select.value); updateExtra(day, id, { portion: portion === 1 ? undefined : portion }); });
  on('eaten', 'change', input => updateExtra(day, id, { eaten: input.checked ? undefined : false }));
  on('edit', 'click', () => openExtraForm(day, { id }));
  on('remove', 'click', () => {
    setDayChange('extras', day, id, null);
    const form = extraForms().find(item => item.dataset.day === day);
    if (form.dataset.editing === id) resetExtraForm(form);
    buildPlanAndShoppingList();
  });
  return row;
}

// Przypisane do posiłku stoi w miejscu dania z planu, reszta jest pod posiłkami w ramce „Dodatkowo”.
function renderDayExtras() {
  const { extras } = readDayChanges();
  const { extra: focusedAction, extraId } = document.activeElement?.dataset || {};
  document.querySelectorAll('.day-extras-list').forEach(list => {
    const { day } = list.dataset;
    const items = Object.entries(extras[day] || {}).filter(([, extra]) => !extra.meal);
    list.replaceChildren(...items.map(([id, extra]) => extraRow('li', day, id, extra)));
    // Wszystkie dodatkowe pozycje dnia są w jednej zwijanej ramce.
    const box = list.closest('.extras-box');
    box.hidden = !items.length;
    box.classList.toggle('is-eaten', items.every(([, extra]) => isExtraEaten(extra)));
    box.querySelector('.extras-names').textContent = items.map(([, extra]) => extra.name).join(', ');
  });
  document.querySelectorAll('.meal-extras').forEach(box => {
    const { day, meal } = box.dataset;
    const items = Object.entries(extras[day] || {}).filter(([, extra]) => extra.meal === meal);
    const entry = box.closest('.meal-entry');
    entry.classList.toggle('is-replaced', items.length > 0);
    box.hidden = !items.length;
    box.replaceChildren(...items.map(([id, extra]) => extraRow('div', day, id, extra)));
    if (!items.length) return;
    const planned = entry.querySelector('select[data-meal]').value;
    if (planned) {
      const note = document.createElement('p');
      note.className = 'extra-hint';
      note.textContent = `Zamiast: ${planned}. ✕ przywraca to danie.`;
      box.append(note);
    }
    entry.classList.remove('is-skipped');
    entry.classList.toggle('is-eaten', items.every(([, extra]) => isExtraEaten(extra)));
    entry.querySelector('.meal-chosen').textContent = items.map(([, extra]) => extra.name).join(', ');
  });
  if (extraId) document.querySelector(`[data-extra="${focusedAction}"][data-extra-id="${extraId}"]`)?.focus({ preventScroll: true });
}

// Pole pod posiłkami dnia: po wpisaniu nazwy pojawia się porcja, waga i szacowane kalorie.
const extraForms = () => [...document.querySelectorAll('.extra-form')];

function extraFormHtml(day) {
  return `
    <form class="extra-form" data-day="${day}" autocomplete="off">
      <input name="name" list="dish-names" maxlength="90" placeholder="+ Spoza bazy przepisów, np. pizza" aria-label="Spoza bazy przepisów: co to było (${day})" />
      <div class="extra-details">
        <label class="extra-meal">Który posiłek <select name="meal"><option value="">Dodatkowo, oprócz posiłków</option>${MEAL_TYPES.map(meal => `<option value="${meal}">${MEAL_LABELS[meal]}</option>`).join('')}</select></label>
        <label class="extra-size">Wielkość <select name="size"><option value="small">Mała</option><option value="medium" selected>Średnia</option><option value="large">Duża</option></select></label>
        <label class="extra-kind" hidden>Jakie było <select name="kind"><option value="">Wybierz</option>${Object.entries(DISH_KINDS).map(([kind, [label]]) => `<option value="${kind}">${label}</option>`).join('')}</select></label>
        <label>Waga (g) <input name="grams" type="number" inputmode="numeric" min="1" max="5000" step="1" /></label>
        <label>kcal (porcja) <input name="calories" type="number" inputmode="numeric" min="0" max="9999" step="1" /></label>
        <span class="extra-form-actions"><button type="button" class="extra-btn extra-cancel">Anuluj</button><button type="submit">Dodaj</button></span>
        <p class="extra-hint" aria-live="polite"></p>
        <div class="extra-search"><button type="button" class="extra-btn extra-search-btn">Szukaj w internecie</button><small>Dla produktów ze sklepu. Do bazy Open Food Facts trafia tylko nazwa.</small></div>
        <div class="extra-products" aria-live="polite" hidden></div>
      </div>
    </form>`;
}

// Wszystkie wpisy spoza bazy od najstarszego: historia tygodni, a na końcu bieżący tydzień.
function readOwnDishes() {
  const inDays = extras => DAYS.flatMap(day => Object.values(extras?.[day] || {}));
  const weeks = [...readWeeklyArchives()].sort((a, b) => String(a?.startDate).localeCompare(String(b?.startDate)));
  return collectOwnDishes([...weeks.flatMap(week => inDays(week?.extras)), ...inDays(readJsonObject(DAY_CHANGES_KEY).extras)]);
}

// Podpowiedzi nazw: najpierw własne dania.
function renderDishNames() {
  const own = [...readOwnDishes().values()].map(({ name }) => name).reverse();
  document.getElementById('dish-names').replaceChildren(...[...new Set([...own, ...Object.keys(DISHES)])].map(name => new Option('', name)));
}

// Skąd wziąć kalorie: wybrany produkt, własny wcześniejszy wpis, lista dań albo wybrany rodzaj nieznanego dania.
function extraEstimate(form) {
  const name = form.elements.name.value.trim();
  const product = form.dataset.product ? JSON.parse(form.dataset.product) : null;
  if (product?.name === name) return { source: 'product', per100: product.per100, portion: 0 };
  const own = readOwnDishes().get(ownDishKey(name));
  if (own) return { source: 'own', per100: own.grams ? own.calories / own.grams * 100 : 0, portion: own.grams, calories: own.calories };
  const dish = estimateDish(name);
  if (dish) return { source: 'list', ...dish };
  const [, per100, portion] = DISH_KINDS[form.elements.kind.value] || [];
  return name && per100 ? { source: 'kind', per100, portion } : null;
}

function extraHint(form, estimate) {
  const { name, grams, calories } = form.elements;
  if (!name.value.trim()) return 'Wpisz, co to było, także z kilku części, np. „schabowy, ziemniaki, surówka”.';
  if (!estimate) return 'Nie znam tego dania. Wybierz, jakie było (ciężkie to np. smażone, z serem lub tłustym sosem), albo wpisz kalorie. Bez nich dzień nie wejdzie do średniej w „Kaloriach”.';
  if (estimate.source === 'product') return `Według Open Food Facts ${estimate.per100} kcal w 100 g. ${grams.value ? 'Porównaj z etykietą, dane bywają błędne.' : 'Wpisz, ile gramów było zjedzone.'}`;
  if (estimate.source === 'own') return `Tak jak ostatnio: ${Math.round(estimate.calories)} kcal${estimate.portion ? ` za ${estimate.portion} g` : ''}. Możesz poprawić.`;
  const value = Number(calories.value);
  const spread = estimate.source === 'kind' ? 0.3 : 0.2; // założenie aplikacji: porcja i tłuszcz zwykle tyle zmieniają
  const near = factor => Math.round(value * factor / 10) * 10;
  const range = !calories.dataset.typed && value >= 50 ? ` Zwykle ${near(1 - spread)}–${near(1 + spread)} kcal.` : '';
  if (estimate.source === 'kind') return `Bardzo przybliżony szacunek.${range} Możesz poprawić.`;
  const scale = (Number(grams.value) || estimate.portion) / estimate.portion;
  const [first] = estimate.parts;
  return [
    estimate.parts.length > 1
      ? `Szacunek: ${estimate.parts.map(part => `${part.name} ${Math.round(part.grams * scale)} g (${Math.round(part.calories * scale)} kcal)`).join(', ')}.`
      : `Szacunek jak dla: ${first.name}, ok. ${Math.round(estimate.per100)} kcal w 100 g.`,
    estimate.included.length ? ` W tym już: ${estimate.included.join(', ')}.` : '',
    estimate.missing.length ? ` Nie doliczono, bo nie ma na liście: ${estimate.missing.join(', ')}.` : '',
    range, ' Możesz poprawić.'
  ].join('');
}

// changed: pole, które właśnie zmieniono. Ręcznie wpisane kalorie zostają, dopóki pole nie zostanie wyczyszczone.
function updateExtraForm(form, changed) {
  const { name, size, kind, grams, calories } = form.elements;
  if (changed === 'name') showProducts(form, null);
  if (changed === 'calories') calories.dataset.typed = calories.value ? 'yes' : '';
  if (changed === 'grams') grams.dataset.typed = grams.value ? 'yes' : '';
  if (changed === 'size') { size.dataset.typed = 'yes'; grams.dataset.typed = ''; }
  const estimate = extraEstimate(form);
  if (changed === 'name' && !size.dataset.typed) size.value = estimate?.size || 'medium'; // „duży kebab” sam ustawia wielkość
  const isKnown = Boolean(estimate?.portion) && estimate.source !== 'kind';
  if (!grams.dataset.typed) grams.value = !estimate?.portion ? '' : estimate.source === 'kind' || size.value === 'medium' ? estimate.portion : dishGrams(estimate, size.value);
  if (!calories.dataset.typed && changed !== 'calories') {
    const weight = Number(grams.value);
    calories.value = !estimate ? '' : estimate.calories !== undefined && (!estimate.portion || weight === estimate.portion) ? Math.round(estimate.calories)
      : weight > 0 ? dishCalories(estimate, weight) : '';
  }
  size.disabled = !isKnown;
  const isUnknown = Boolean(name.value.trim()) && (!estimate || estimate.source === 'kind');
  form.querySelector('.extra-kind').hidden = !isUnknown;
  form.querySelector('.extra-size').hidden = isUnknown;
  form.querySelector('.extra-search').hidden = name.value.trim().length < 3;
  form.classList.toggle('is-open', Boolean(name.value.trim() || form.dataset.open));
  form.querySelector('[type="submit"]').textContent = form.dataset.editing ? 'Zapisz' : 'Dodaj';
  form.querySelector('.extra-hint').textContent = extraHint(form, estimate);
}

// products: lista z internetu, tekst komunikatu albo null (nic).
function showProducts(form, products) {
  const box = form.querySelector('.extra-products');
  box.hidden = products === null;
  if (!Array.isArray(products)) { box.textContent = products || ''; return; }
  box.replaceChildren(...products.map(product => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'meal-replacement-option';
    const title = document.createElement('strong');
    title.textContent = product.name;
    const meta = document.createElement('small');
    meta.textContent = `${product.per100} kcal w 100 g`;
    button.append(title, meta);
    button.addEventListener('click', () => {
      form.elements.name.value = product.name;
      form.dataset.product = JSON.stringify(product);
      ['grams', 'calories'].forEach(field => { form.elements[field].value = ''; form.elements[field].dataset.typed = ''; });
      showProducts(form, null);
      updateExtraForm(form);
      form.elements.grams.focus();
    });
    return button;
  }));
}

async function searchForExtra(form) {
  const text = form.elements.name.value.trim();
  if (text.length < 3) return;
  const button = form.querySelector('.extra-search-btn');
  button.disabled = true;
  showProducts(form, 'Szukam…');
  let result;
  try {
    const products = await searchProducts(text);
    result = products.length ? products : 'Nic nie znaleziono. Spróbuj krótszej nazwy z marką, np. „skyr Piątnica”, albo wpisz kalorie z etykiety.';
  } catch {
    result = 'Baza nie odpowiada albo nie ma internetu. Spróbuj później albo wpisz kalorie z etykiety.';
  }
  button.disabled = false;
  if (form.elements.name.value.trim() === text) showProducts(form, result); // w międzyczasie mogła się zmienić nazwa
}

function submitExtra(form) {
  const { name, grams, calories, meal } = form.elements;
  const { day, editing } = form.dataset;
  const text = name.value.trim();
  if (!text) return;
  const old = (editing && readDayChanges().extras[day]?.[editing]) || {};
  const id = editing || `x_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  if (meal.value) setMealEaten(day, meal.value, false); // danie z planu jest zastąpione, a nie zjedzone ani pominięte
  setDayChange('extras', day, id, {
    name: grams.value ? `${text}, ${grams.value} g` : text,
    ...(calories.value === '' ? {} : { calories: Number(calories.value) }),
    ...(old.portion ? { portion: old.portion } : {}),
    ...(meal.value ? { meal: meal.value } : {}),
    ...(old.eaten === false ? { eaten: false } : {})
  });
  if (meal.value) setMealHidden(document.querySelector(`.hide-meal-btn[data-day="${day}"][data-meal="${meal.value}"]`), false);
  resetExtraForm(form);
  buildPlanAndShoppingList();
  renderDishNames();
}

function resetExtraForm(form) {
  form.reset();
  ['size', 'grams', 'calories'].forEach(field => { form.elements[field].dataset.typed = ''; });
  form.dataset.product = '';
  showProducts(form, null);
  form.dataset.editing = '';
  form.dataset.open = '';
  updateExtraForm(form);
}

// Otwiera pole dnia dla wybranego posiłku (meal) albo do poprawienia zapisanej pozycji (id).
function openExtraForm(day, { meal = '', id = '' }) {
  const form = extraForms().find(item => item.dataset.day === day);
  const extra = readDayChanges().extras[day]?.[id];
  resetExtraForm(form);
  form.dataset.open = 'yes';
  form.elements.meal.value = extra?.meal || meal;
  if (extra) {
    const { name, grams } = splitExtraName(extra.name);
    form.dataset.editing = id;
    form.elements.name.value = name;
    form.elements.grams.value = grams || '';
    form.elements.calories.value = Number.isFinite(extra.calories) ? extra.calories : '';
    ['grams', 'calories'].forEach(field => { form.elements[field].dataset.typed = 'yes'; }); // zapisane liczby zostają, dopóki się ich nie zmieni
  }
  updateExtraForm(form);
  form.scrollIntoView({ block: 'center' });
  form.elements.name.focus({ preventScroll: true });
}

// Odświeżenie planu (np. po synchronizacji) nie może skasować tego, co ktoś właśnie wpisuje.
function keepExtraForms() {
  const kept = extraForms().filter(form => form.elements.name.value || form.dataset.open).map(form => ({
    day: form.dataset.day,
    editing: form.dataset.editing || '',
    open: form.dataset.open || '',
    product: form.dataset.product || '',
    fields: ['name', 'meal', 'size', 'kind', 'grams', 'calories'].map(field => [field, form.elements[field].value, form.elements[field].dataset.typed || '']),
    focused: form.contains(document.activeElement) ? document.activeElement.name : ''
  }));
  return () => kept.forEach(({ day, fields, focused, editing, open, product }) => {
    const form = extraForms().find(item => item.dataset.day === day);
    Object.assign(form.dataset, { editing, open, product });
    fields.forEach(([field, value, typed]) => {
      form.elements[field].value = value;
      form.elements[field].dataset.typed = typed;
    });
    updateExtraForm(form);
    if (focused) form.elements[focused]?.focus();
  });
}

function setupExtraForms() {
  renderDishNames();
  const plan = document.getElementById('plan-output');
  plan.addEventListener('input', event => {
    const form = event.target.closest('.extra-form');
    if (form) updateExtraForm(form, event.target.name);
  });
  plan.addEventListener('click', event => {
    if (event.target.matches('.extra-cancel')) resetExtraForm(event.target.form);
    if (event.target.matches('.extra-search-btn')) searchForExtra(event.target.form);
  });
  plan.addEventListener('submit', event => {
    event.preventDefault();
    if (event.target.matches('.extra-form')) submitExtra(event.target);
  });
}

function summarizePastWeek({ meals, swaps, eaten, portions, skipped, extras }) {
  const selected = Object.fromEntries(DAYS.map(day => [day, Object.fromEntries(Object.entries(meals?.[day] || {}).map(([meal, recipe]) => [meal, applySwaps(recipe, swaps?.[day]?.[meal])]))]));
  return summarizeWeek(selected, eaten, portions, { skipped, extras });
}

// Podsumowanie tygodnia nad planem.
function renderWeekSummary(selectedByDay, eaten, portions) {
  const past = shownPastWeek();
  const week = past ? summarizePastWeek(past) : summarizeWeek(selectedByDay, eaten, portions, readDayChanges());
  // Miniony tydzień bez planu: same zera nic nie mówią, wystarczy komunikat.
  document.getElementById('week-summary').hidden = Boolean(past) && !week.plannedMeals && !week.eatenMeals;
  const setText = (id, text) => { document.getElementById(id).textContent = text; };
  const notes = [week.addedMeals && `w tym dodatkowe: ${week.addedMeals}`, week.skippedMeals && `✕: ${week.skippedMeals}`].filter(Boolean);
  setText('week-meals', isNextWeek() ? `${week.plannedMeals} z ${DAYS.length * MEAL_TYPES.length}` : `${week.eatenMeals} z ${week.plannedMeals}`);
  if (!isNextWeek()) setText('week-meals-label', `Posiłki ✓${notes.length ? ` (${notes.join(', ')})` : ''}`);
  setText('week-calories', isNextWeek() ? `${week.plannedCalories} kcal` : `${week.eatenCalories} z ${week.plannedCalories} kcal`);
  setText('week-average', week.averageCalories ? `${week.averageCalories} kcal` : '–');
  renderDaySummary(selectedByDay, eaten, portions);
}

const getTodayName = () => DAYS[(new Date().getDay() + 6) % 7];
let summaryDate = ''; // po północy trzeba przeliczyć na nowy dzień

// Dzisiejszy dzień nad podsumowaniem tygodnia. Przy minionym i następnym tygodniu go nie ma.
function renderDaySummary(selectedByDay, eaten, portions) {
  const box = document.getElementById('day-summary');
  summaryDate = getLocalDateKey(new Date());
  box.hidden = isNextWeek() || Boolean(shownPastWeek());
  if (box.hidden) return;
  const day = getTodayName();
  const { skipped, extras } = readDayChanges();
  const one = data => ({ [day]: data[day] });
  const meals = summarizeWeek(one(selectedByDay), one(eaten), one(portions), { skipped: one(skipped), extras: one(extras) });
  const { planned, eaten: done } = summarizeDay(selectedByDay[day], eaten[day], portions[day], extras[day]);
  const balance = done.calories - planned.calories;
  const setText = (id, text) => { document.getElementById(id).textContent = text; };
  const notes = [meals.addedMeals && `w tym dodatkowe: ${meals.addedMeals}`, meals.skippedMeals && `✕: ${meals.skippedMeals}`].filter(Boolean);
  setText('day-summary-title', `Podsumowanie dnia: ${day.toLowerCase()}, ${getPlannerDayDate(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })}`);
  setText('day-meals-label', `Posiłki ✓${notes.length ? ` (${notes.join(', ')})` : ''}`);
  setText('day-meals', `${meals.eatenMeals} z ${meals.plannedMeals}`);
  setText('day-calories', `${done.calories} z ${planned.calories} kcal`);
  const note = document.getElementById('day-calories-note');
  note.textContent = !planned.calories ? 'brak planu na dziś'
    : balance < 0 ? `zostało ${-balance} kcal`
      : balance > 0 ? `o ${balance} kcal więcej, niż było w planie` : 'zgodnie z planem';
  [note, document.getElementById('day-calories')].forEach(element => {
    element.classList.toggle('is-good', planned.calories > 0 && balance === 0);
    element.classList.toggle('is-watch', planned.calories > 0 && balance > 0);
  });
  const hasMacros = MACRO_FIELDS.some(field => planned[field] > 0);
  document.getElementById('day-macros').replaceChildren(...(hasMacros ? MACRO_FIELDS.map(field => {
    const item = document.createElement('span');
    item.textContent = `${MACRO_LABELS[field]} ${done[field]} z ${planned[field]} g`;
    return item;
  }) : ['–']));
  setText('day-macros-note', hasMacros && Object.values(extras[day] || {}).some(isExtraEaten) ? 'bez dań spoza bazy, mają tylko kalorie' : '');
}

function renderDayCalories(selectedByDay, portions = readPortions()) {
  const eaten = readMealEaten();
  const { extras } = readDayChanges();
  renderWeekSummary(selectedByDay, eaten, portions);
  DAYS.forEach(day => {
    const { planned, eaten: eatenTotals } = summarizeDay(selectedByDay[day], eaten[day], portions[day], extras[day]);
    const totalCalories = planned.calories;
    const eatenCalories = eatenTotals.calories;
    const output = document.querySelector(`.day-calories[data-day="${day}"]`);
    if (!output) return;
    const balance = eatenCalories - totalCalories;
    output.textContent = isNextWeek() ? `${totalCalories} kcal` : `${eatenCalories} z ${totalCalories} kcal`;
    output.title = !totalCalories ? 'Brak zaplanowanych posiłków' : isNextWeek() ? 'Kalorie w planie' : balance < 0
      ? `Do planu brakuje ${Math.abs(balance)} kcal`
      : balance > 0 ? `Plan przekroczony o ${balance} kcal` : 'Bilans zgodny z planem';
    // Zielony: zgodnie z planem. Pomarańczowy: ponad plan albo miniony dzień z brakami. Dzień, który trwa, nie ma koloru.
    const isOver = !isNextWeek() && totalCalories > 0 && balance > 0;
    const isPast = getLocalDateKey(getPlannerDayDate(day)) < getLocalDateKey(new Date());
    output.classList.toggle('is-watch', isOver || (!isNextWeek() && isPast && balance < 0));
    output.classList.toggle('is-good', !isNextWeek() && totalCalories > 0 && balance === 0);

    // Pomarańczowy komunikat, gdy odhaczone i dodatkowe jedzenie ma więcej kalorii niż plan dnia.
    const over = document.querySelector(`.day-over[data-day="${day}"]`);
    over.hidden = !isOver || day === getTodayName(); // dzisiaj mówi o tym podsumowanie dnia
    over.textContent = over.hidden ? '' : `O ${balance} kcal więcej, niż było w planie na ten dzień.`;

    const macrosOutput = document.querySelector(`.day-macros[data-day="${day}"]`);
    if (macrosOutput) {
      const showMacros = MACRO_FIELDS.some(field => planned[field] > 0);
      macrosOutput.hidden = !showMacros;
      macrosOutput.textContent = showMacros ? `Makro (plan): ${formatMacros(planned)}` : '';
      macrosOutput.title = showMacros ? `Odhaczone ✓: ${formatMacros(eatenTotals)}` : '';
    }
  });
}

// Gdy dzień przekracza plan, pomarańczową ramkę dostaje tylko to, co podbiło kalorie:
// jedzenie spoza bazy, które ma więcej kcal niż danie z planu, i zjedzone pozycje dodatkowe.
function markMealsOverPlan(selectedByDay, portions) {
  const eaten = readMealEaten();
  const { extras } = readDayChanges();
  const mark = (element, isOver) => element.classList.toggle('is-over-plan', isOver);
  DAYS.forEach(day => {
    const totals = summarizeDay(selectedByDay[day], eaten[day], portions[day], extras[day]);
    const isOver = !isNextWeek() && totals.planned.calories > 0 && totals.eaten.calories > totals.planned.calories;
    document.querySelectorAll(`.meal-extras[data-day="${day}"]`).forEach(box => {
      const { meal } = box.dataset;
      const recipe = selectedByDay[day]?.[meal];
      const planned = recipe ? recipeNutrition(recipe, normalizePortion(portions[day]?.[meal])).calories : 0;
      mark(box.closest('.meal-entry'), isOver && sumExtras(mealExtras(extras[day], meal)).calories > Math.round(planned));
    });
    const list = document.querySelector(`.day-extras-list[data-day="${day}"]`);
    if (!list) return;
    const added = Object.values(extras[day] || {}).filter(extra => !extra.meal);
    const raises = added.map(extra => isOver && isExtraEaten(extra) && extraCalories(extra) > 0);
    [...list.children].forEach((row, index) => mark(row, raises[index]));
    mark(list.closest('.extras-box'), raises.some(Boolean));
  });
}

let lastSelectedByDay = {};

function buildPlanAndShoppingList() {
  renderChosenMeals();
  const recipes = readRecipes();
  const byName = recipesByName(recipes);
  const portions = readPortions();
  const swaps = readSwaps();
  const selectedByDay = {};

  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    // Zwinięcie dnia lub posiłku to tylko widok - nadal liczy się do bilansu i listy zakupów.
    const day = select.dataset.day;
    const meal = select.dataset.meal;
    const name = select.value;

    if (!selectedByDay[day]) {
      selectedByDay[day] = {};
    }

    selectedByDay[day][meal] = applySwaps(byName.get(name), swaps[day]?.[meal]) || null;
  });

  lastSelectedByDay = selectedByDay;
  renderDayCalories(selectedByDay, portions);
  generateShoppingList(selectedByDay, portions);
  renderDailyRecipeDetails(selectedByDay, portions);
  renderSwapNotes(selectedByDay, portions);
  syncMealEatenCheckboxes();
  renderDayExtras();
  markMealsOverPlan(selectedByDay, portions);
  saveCurrentWeeklyPlan(recipes);
}

function refreshShoppingListPreview() {
  buildPlanAndShoppingList();
}

// Czy w podanych dniach jest już wybrany jakiś posiłek.
function hasPlannedMeals(days) {
  return [...document.querySelectorAll('select[data-day][data-meal]')]
    .some(select => days.includes(select.dataset.day) && select.value);
}

// Ostatni tydzień z planem przed tygodniem pokazywanym na ekranie.
function previousWeekPlan() {
  const { startDate } = getPlannerWeekMetadata();
  return [...readWeeklyArchives(), ...(isNextWeek() ? [readWeeklyDraft()] : [])]
    .filter(week => week?.startDate < startDate && weekRecipeNames(week).length)
    .sort((first, second) => second.startDate.localeCompare(first.startDate))[0] || null;
}

// Losuje posiłki dla podanych dni bez powtórek w tygodniu, w miarę możliwości inne niż w poprzednim. Zwraca liczbę wylosowanych.
function drawMeals(days, recipes) {
  let generatedMeals = 0;
  const selects = [...document.querySelectorAll('select[data-day][data-meal]')].filter(select => select.value);
  const week = new Set(selects.filter(select => !days.includes(select.dataset.day)).map(select => select.value));
  const avoid = new Set([
    ...weekRecipeNames(previousWeekPlan()),
    // Ponowne losowanie jednego dnia ma dać inne dania niż przed chwilą.
    ...(days.length === 1 ? selects.filter(select => days.includes(select.dataset.day)).map(select => select.value) : [])
  ]);
  days.forEach(day => {
    const usedRecipeNames = new Set();

    MEAL_TYPES.forEach(meal => {
      const select = document.querySelector(`select[data-day="${day}"][data-meal="${meal}"]`);
      if (!select) return;

      const candidate = pickMealRecipe(recipes, meal, { week, avoid, day: usedRecipeNames });

      select.value = candidate ? candidate.name : '';
      setMealEaten(day, meal, false);
      setMealSwaps(day, meal);
      if (candidate) {
        usedRecipeNames.add(candidate.name);
        week.add(candidate.name);
        generatedMeals++;
      }
    });
  });
  buildPlanAndShoppingList();
  return generatedMeals;
}

function generateMeals(days, question, successMessage) {
  const recipes = readRecipes();
  if (!recipes.length) {
    showPlannerMessage('Brak przepisów. Dodaj przepis, aby wygenerować posiłki.');
    return;
  }
  if (hasPlannedMeals(days) && !confirm(question)) return;

  const generatedMeals = drawMeals(days, recipes);
  const totalMeals = days.length * MEAL_TYPES.length;
  showPlannerMessage(
    generatedMeals === totalMeals
      ? successMessage
      : `Wylosowano ${generatedMeals} z ${totalMeals} posiłków. Dodaj więcej przepisów, aby uzupełnić pozostałe pola.`
  );
}

function generateWeekMeals() {
  generateMeals(
    DAYS,
    isNextWeek()
      ? 'Wylosować nowy plan na następny tydzień? Zaplanowane w nim posiłki zostaną zastąpione.'
      : 'Wylosować nowy plan na cały tydzień? Obecne posiłki i znaczniki ✓ zostaną zastąpione.',
    `Wylosowano posiłki na ${isNextWeek() ? 'następny' : 'cały'} tydzień (${DAYS.length * MEAL_TYPES.length}).`
  );
}

function generateDayMeals(day) {
  generateMeals(
    [day],
    `${day}: wylosować nowe posiłki? Obecne posiłki i znaczniki ✓ z tego dnia zostaną zastąpione.`,
    `${day}: wylosowano posiłki.`
  );
}

function clearDay(day) {
  if (!hasPlannedMeals([day])) {
    showPlannerMessage(`${day}: plan jest już pusty.`);
    return;
  }
  if (!confirm(`${day}: wyczyścić plan? Posiłki, porcje i znaczniki ✓ z tego dnia zostaną usunięte.`)) return;
  document.querySelectorAll(`select[data-day="${day}"][data-meal]`).forEach(select => {
    select.value = '';
    setPortion(day, select.dataset.meal, 1);
    setMealEaten(day, select.dataset.meal, false);
    setMealSwaps(day, select.dataset.meal);
  });
  document.querySelectorAll(`.meal-portion-select[data-portion-day="${day}"]`).forEach(select => {
    select.value = '1';
  });
  buildPlanAndShoppingList();
  showPlannerMessage(`${day}: wyczyszczono plan.`);
}

function refreshCurrentWeek() {
  if (hasPlannedMeals(DAYS) && !confirm(isNextWeek() ? 'Wyczyścić plan następnego tygodnia? Wszystkie posiłki i porcje zostaną usunięte.' : 'Wyczyścić plan całego tygodnia? Wszystkie posiłki, porcje i znaczniki ✓ zostaną usunięte.')) return;
  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    select.value = '';
  });
  saveMealEaten({});
  savePortions({});
  saveSwaps({});

  renderMealSelectors(readRecipes());
  renderRecipeDrawer();

  showPlannerMessage(`Wyczyszczono plan ${dietWeekName(getPlannerWeekMetadata().startDate, 'tygodnia')}.`);
}

function setDayHidden(dayBox, isHidden) {
  dayBox.classList.toggle('is-hidden', isHidden);
  const button = dayBox.querySelector('.hide-day-btn');
  button.setAttribute('aria-expanded', String(!isHidden));
  button.title = isHidden ? 'Rozwiń dzień' : 'Zwiń dzień';
}

function setMealHidden(button, isHidden) {
  button.closest('.meal-entry').classList.toggle('is-hidden', isHidden);
  button.setAttribute('aria-expanded', String(!isHidden));
  button.title = isHidden ? 'Rozwiń posiłek' : 'Zwiń posiłek';
}

// Zwinięty posiłek pokazuje obok nazwy wybrane danie.
function renderChosenMeals() {
  document.querySelectorAll('.meal-entry').forEach(entry => {
    entry.querySelector('.meal-chosen').textContent = entry.querySelector('select[data-meal]').value || 'nie wybrano';
  });
}

function getActivePlannerDay() {
  return document.querySelector('.day-box.is-active-day')?.dataset.day
    || DAYS[(new Date().getDay() + 6) % 7];
}

function setActivePlannerDay(day) {
  document.querySelectorAll('.day-box').forEach(dayBox => {
    dayBox.classList.toggle('is-active-day', dayBox.dataset.day === day);
  });
  const dailyRecipeDay = document.getElementById('daily-recipe-day');
  if (dailyRecipeDay) dailyRecipeDay.value = day;
}

function showOnlyCurrentDay() {
  const currentDay = isNextWeek() ? DAYS[0] : DAYS[(new Date().getDay() + 6) % 7];
  document.querySelectorAll('.day-box').forEach(dayBox => {
    setDayHidden(dayBox, dayBox.dataset.day !== currentDay);
  });
  setActivePlannerDay(currentDay);
  buildPlanAndShoppingList();
}

function renderMealSelectors(recipes) {
  const activeDay = getActivePlannerDay();
  renderWeekLabels();
  const planOutput = document.getElementById('plan-output');
  const portions = readPortions();
  // Lista przepisów jest taka sama dla każdego dnia - budujemy ją raz na posiłek, a nie dla każdego pola.
  const optionsByMeal = {};
  MEAL_TYPES.forEach(meal => {
    const isMatching = recipe => recipe.type === meal || (meal === 'lunch' && recipe.type === 'śniadanie');
    const optionGroup = (label, items) => (items.length
      ? `<optgroup label="${label}">${items.map(recipe => `<option value="${escapeHtml(recipe.name)}">${escapeHtml(recipe.name)} · ${Math.round(Number(recipe.calories) || 0)} kcal</option>`).join('')}</optgroup>`
      : '');
    optionsByMeal[meal] = recipes.length
      ? optionGroup('Pasują do posiłku', recipes.filter(isMatching)) + optionGroup('Inne przepisy', recipes.filter(recipe => !isMatching(recipe)))
      : '<option value="">-- Brak przepisów --</option>';
  });
  const previousSelections = {};
  planOutput.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    previousSelections[`${select.dataset.day}|${select.dataset.meal}`] = select.value;
  });
  // Posiłki są domyślnie zwinięte. Rozwinięte zostają takie po odświeżeniu planu.
  const openMeals = new Set([...planOutput.querySelectorAll('.meal-entry:not(.is-hidden) .hide-meal-btn')].map(button => `${button.dataset.day}|${button.dataset.meal}`));
  const openExtras = new Set([...planOutput.querySelectorAll('.extras-box[open]')].map(box => box.dataset.day));
  const restoreExtraForms = keepExtraForms();
  planOutput.innerHTML = DAYS.map(day => {
    const date = getPlannerDayDate(day);
    const formattedDate = date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const selectors = MEAL_TYPES.map(meal => {
      const label = MEAL_LABELS[meal];
      const options = optionsByMeal[meal];
      const portion = getPortion(portions, day, meal);
      const portionOptions = portionOptionsHtml(portion);

      const previousSelection = previousSelections[`${day}|${meal}`] || '';
      const selectedValue = previousSelection ? ` data-selected="${escapeHtml(previousSelection)}"` : '';
      return `
        <div class="meal-entry">
          <button type="button" class="hide-meal-btn" data-day="${day}" data-meal="${meal}" title="Zwiń posiłek" aria-expanded="true">${label}<span class="meal-chosen"></span></button>
          <div class="meal-selector-stack">
            <div class="meal-extras" data-day="${day}" data-meal="${meal}" hidden></div>
            <div class="meal-selection-row">
              <select data-day="${day}" data-meal="${meal}"${selectedValue}>
                <option value="">-- Wybierz --</option>
                ${isNextWeek() ? '' : `<option value="${OUTSIDE_OPTION}">+ Spoza bazy przepisów…</option>`}
                ${options}
              </select>
              <div class="meal-mini-actions">
              <select class="meal-portion-select" data-portion-day="${day}" data-portion-meal="${meal}" title="Liczba porcji" aria-label="Porcje: ${label} (${day})">${portionOptions}</select>
              <label class="meal-eaten-toggle" title="Odhacz posiłek">
                <input type="checkbox" class="meal-eaten-checkbox" data-day="${day}" data-meal="${meal}" aria-label="Odhacz posiłek: ${label} (${day})" />
              </label>
              <button type="button" class="meal-skip-btn" data-day="${day}" data-meal="${meal}" title="Tego posiłku nie było" aria-label="Nie było posiłku: ${label} (${day})" aria-pressed="false">✕</button>
              <button type="button" class="meal-replace-btn" data-day="${day}" data-meal="${meal}" title="Zamień danie" aria-label="Zamień danie: ${label}">⇄</button>
              </div>
            </div>
            <p class="meal-swap-note" data-day="${day}" data-meal="${meal}" hidden></p>
            </div>
          </div>
      `;
    }).join('');

    return `
      <div class="day-box" data-day="${day}">
        <div class="day-header">
          <div class="day-header-controls">
            <strong><button type="button" class="hide-day-btn" data-day="${day}" title="Zwiń dzień" aria-expanded="true">${day} <span class="day-date">| ${formattedDate.slice(0, 5)}<span class="date-year">${formattedDate.slice(5)}</span></span></button></strong>
            <span class="day-calories" data-day="${day}">0 z 0 kcal</span>
            <span class="day-macros" data-day="${day}" hidden></span>
            <details class="day-menu" name="day-menu">
              <summary title="Więcej" aria-label="Więcej: ${day}">⋯</summary>
              <div class="day-menu-list">
                <button type="button" class="draw-day-btn" data-day="${day}" aria-label="Losuj posiłki: ${day}"><span aria-hidden="true">🎲</span>Losuj posiłki</button>
                <button type="button" class="copy-day-btn" data-day="${day}" aria-label="Kopiuj na inne dni: ${day}"><span aria-hidden="true">⧉</span>Kopiuj na inne dni</button>
                <button type="button" class="clear-day-btn" data-day="${day}" aria-label="Wyczyść dzień: ${day}"><span aria-hidden="true">✕</span>Wyczyść dzień</button>
              </div>
            </details>
          </div>
        </div>
        <p class="day-over" data-day="${day}" role="status" hidden></p>
        ${selectors}
        <div class="day-extras">
          <details class="extras-box" data-day="${day}" ${openExtras.has(day) ? 'open' : ''} hidden>
            <summary>Dodatkowo<span class="extras-names"></span></summary>
            <ul class="day-extras-list" data-day="${day}"></ul>
          </details>
          ${extraFormHtml(day)}
        </div>
      </div>
    `;
  }).join('');

  restoreExtraForms();
  setActivePlannerDay(activeDay);

  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    const selected = select.dataset.selected;
    if (selected) {
      select.value = selected;
    }
    select.addEventListener('change', () => {
      if (select.value === OUTSIDE_OPTION) { // danie z planu zostaje, dopóki nic nie zostanie dodane
        const { day, meal } = select.dataset;
        select.value = lastSelectedByDay[day]?.[meal]?.name || '';
        setActivePlannerDay(day);
        openExtraForm(day, { meal });
        return;
      }
      setMealEaten(select.dataset.day, select.dataset.meal, false);
      setMealSwaps(select.dataset.day, select.dataset.meal);
      setActivePlannerDay(select.dataset.day);
      buildPlanAndShoppingList();
    });
  });

  document.querySelectorAll('.meal-portion-select').forEach(select => {
    select.addEventListener('change', () => {
      setPortion(select.dataset.portionDay, select.dataset.portionMeal, select.value);
      setActivePlannerDay(select.dataset.portionDay);
      buildPlanAndShoppingList();
    });
  });

  document.querySelectorAll('.copy-day-btn').forEach(button => {
    button.addEventListener('click', () => {
      setActivePlannerDay(button.dataset.day);
      openCopyDayDialog(button.dataset.day);
    });
  });

  document.querySelectorAll('.draw-day-btn').forEach(button => {
    button.addEventListener('click', () => {
      setActivePlannerDay(button.dataset.day);
      generateDayMeals(button.dataset.day);
    });
  });

  document.querySelectorAll('.clear-day-btn').forEach(button => {
    button.addEventListener('click', () => {
      setActivePlannerDay(button.dataset.day);
      clearDay(button.dataset.day);
    });
  });

  document.querySelectorAll('.meal-eaten-checkbox').forEach(checkbox => {
    checkbox.addEventListener('change', () => {
      setMealEaten(checkbox.dataset.day, checkbox.dataset.meal, checkbox.checked);
      setActivePlannerDay(checkbox.dataset.day);
      buildPlanAndShoppingList();
    });
  });
  syncMealEatenCheckboxes();

  document.querySelectorAll('.meal-skip-btn').forEach(button => {
    button.addEventListener('click', () => {
      const isSkipped = button.getAttribute('aria-pressed') !== 'true';
      setMealSkipped(button.dataset.day, button.dataset.meal, isSkipped);
      setActivePlannerDay(button.dataset.day);
      buildPlanAndShoppingList();
      showPlannerMessage(isSkipped ? 'Zaznaczone ✕: tego posiłku nie było. Jeśli zamiast niego było coś innego, wybierz przy nim „+ Spoza bazy przepisów”.' : '');
    });
  });

  document.querySelectorAll('.meal-replace-btn').forEach(button => {
    button.addEventListener('click', () => {
      setActivePlannerDay(button.dataset.day);
      openMealReplacementDialog(button.dataset.day, button.dataset.meal);
    });
  });

  document.querySelectorAll('.day-box').forEach(dayBox => {
    dayBox.addEventListener('pointerdown', event => {
      if (!dayBox.classList.contains('is-hidden') && !event.target.closest('.hide-day-btn')) {
        setActivePlannerDay(dayBox.dataset.day);
      }
    });
  });

  document.querySelectorAll('.hide-meal-btn').forEach(button => {
    button.addEventListener('click', () => {
      setMealHidden(button, !button.closest('.meal-entry').classList.contains('is-hidden'));
    });
    setMealHidden(button, !openMeals.has(`${button.dataset.day}|${button.dataset.meal}`));
  });

  document.querySelectorAll('.hide-day-btn').forEach(button => {
    button.addEventListener('click', () => {
      const dayBox = button.closest('.day-box');
      const willBeHidden = !dayBox.classList.contains('is-hidden');
      setDayHidden(dayBox, willBeHidden);
      if (!willBeHidden) {
        setActivePlannerDay(dayBox.dataset.day);
      } else if (dayBox.classList.contains('is-active-day')) {
        const nextVisibleDay = document.querySelector('.day-box:not(.is-hidden)')?.dataset.day;
        if (nextVisibleDay) setActivePlannerDay(nextVisibleDay);
      }
      // Plan się nie zmienił, więc wystarczy pokazać przepisy wybranego dnia.
      renderDailyRecipeDetails(lastSelectedByDay);
    });
  });

  buildPlanAndShoppingList();
}

function readPlanFromSelects() {
  const portions = readPortions();
  const swaps = readSwaps();
  const plan = {};
  document.querySelectorAll('select[data-day][data-meal]').forEach(select => {
    if (!select.value) return;
    const { day, meal } = select.dataset;
    if (!plan[day]) plan[day] = {};
    plan[day][meal] = { name: select.value, portion: getPortion(portions, day, meal), swaps: swaps[day]?.[meal] };
  });
  return plan;
}

// Ustawia wybory i porcje dla podanych dni; znaczniki ✓ tych dni są usuwane.
function applyPlanToDays(plan, days) {
  const recipes = readRecipes();
  days.forEach(day => {
    MEAL_TYPES.forEach(meal => {
      const select = document.querySelector(`select[data-day="${day}"][data-meal="${meal}"]`);
      const entry = plan[day]?.[meal];
      const recipe = entry && recipes.find(item => sameRecipeName(item, entry.name));
      if (select) select.value = recipe ? recipe.name : '';
      setPortion(day, meal, recipe ? entry.portion : 1);
      setMealSwaps(day, meal, recipe ? entry.swaps : {});
      setMealEaten(day, meal, false);
    });
  });
  renderMealSelectors(recipes);
}

function openCopyDayDialog(day) {
  const dialog = document.getElementById('copy-day-dialog');
  const list = document.getElementById('copy-day-targets');
  dialog.dataset.day = day;
  document.getElementById('copy-day-label').textContent = `Skopiuj posiłki i porcje z dnia: ${day}.`;
  document.getElementById('copy-day-feedback').textContent = '';
  list.replaceChildren(...DAYS.filter(item => item !== day).map(item => {
    const label = document.createElement('label');
    label.className = 'copy-day-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = item;
    label.append(checkbox, ` ${item}`);
    return label;
  }));
  dialog.showModal();
}

function copyDayToSelectedDays() {
  const dialog = document.getElementById('copy-day-dialog');
  const fromDay = dialog.dataset.day;
  const targets = [...document.querySelectorAll('#copy-day-targets input:checked')].map(input => input.value);
  if (!targets.length) {
    document.getElementById('copy-day-feedback').textContent = 'Zaznacz co najmniej jeden dzień.';
    return;
  }
  applyPlanToDays(copyDayPlan(readPlanFromSelects(), fromDay, targets), targets);
  dialog.close();
  showPlannerMessage(`Skopiowano ${fromDay} na: ${targets.join(', ')}.`);
}

// Ostatni stan planu zapisujemy też przy przełączeniu karty i zamykaniu strony.
function setupSaveOnLeave() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveCurrentWeeklyPlan();
  });
  window.addEventListener('pagehide', () => saveCurrentWeeklyPlan());
}

function setupForm() {
  loadRecipesFromIndex();
  const weeklyDraft = prepareCurrentWeek();
  const recipes = readRecipes();
  document.getElementById('daily-recipe-day').value = DAYS[(new Date().getDay() + 6) % 7];
  renderMealSelectors(recipes);
  restoreWeeklyPlanSelections(weeklyDraft);
  showOnlyCurrentDay();
  renderRecipeDrawer();
  renderIngredientSuggestions();
  weeklyPlanReady = true;
  buildPlanAndShoppingList();
  setInterval(checkForWeekRollover, 60000);
  window.addEventListener('focus', checkForWeekRollover);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkForWeekRollover();
  });

  const recipeDialog = document.getElementById('recipe-dialog');
  const shoppingListDialog = document.getElementById('shopping-list-dialog');
  const mealReplaceDialog = document.getElementById('meal-replace-dialog');
  const showRecipeTab = document.getElementById('show-recipe-tab');
  const showShoppingListTab = document.getElementById('show-shopping-list-tab');
  const setDrawerOpen = activeDrawer => {
    if (activeDrawer === 'recipes' && !recipeDialog.open) {
      recipeDialog.showModal();
    } else if (activeDrawer !== 'recipes' && recipeDialog.open) {
      recipeDialog.close();
    }
    if (activeDrawer === 'shopping-list' && !shoppingListDialog.open) {
      shoppingListDialog.showModal();
    } else if (activeDrawer !== 'shopping-list' && shoppingListDialog.open) {
      shoppingListDialog.close();
    }
    showRecipeTab.hidden = Boolean(activeDrawer);
    showShoppingListTab.hidden = Boolean(activeDrawer);
  };
  const setRecipeDrawerOpen = isOpen => setDrawerOpen(isOpen ? 'recipes' : null);

  showRecipeTab.addEventListener('click', () => {
    setRecipeDrawerOpen(true);
  });

  showShoppingListTab.addEventListener('click', () => {
    document.getElementById('shopping-list-scope').value = 'week';
    refreshShoppingListPreview();
    setDrawerOpen('shopping-list');
  });

  recipeDialog.addEventListener('click', event => {
    if (event.target === recipeDialog) setDrawerOpen(null);
  });

  recipeDialog.addEventListener('cancel', event => {
    event.preventDefault();
    setDrawerOpen(null);
  });

  shoppingListDialog.addEventListener('click', event => {
    if (event.target === shoppingListDialog) setDrawerOpen(null);
  });

  shoppingListDialog.addEventListener('cancel', event => {
    event.preventDefault();
    setDrawerOpen(null);
  });

  // Menu „⋯” przy dniu zamyka się po wyborze, kliknięciu obok i klawiszem Escape.
  const openDayMenu = () => document.querySelector('.day-menu[open]');
  document.addEventListener('click', event => {
    const menu = openDayMenu();
    if (menu && !event.target.closest('.day-menu > summary')) menu.open = false;
  }, true);
  document.addEventListener('keydown', event => {
    const menu = openDayMenu();
    if (event.key !== 'Escape' || !menu) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.querySelector('#recipe-preview-dialog[open], #pdf-scan-dialog[open], #meal-replace-dialog[open]')) {
      // Okno nad centrum przepisów zamyka się samo (domyślna obsługa Escape).
    } else if (event.key === 'Escape' && (recipeDialog.open || shoppingListDialog.open)) {
      event.preventDefault();
      setDrawerOpen(null);
    }
  });

  recipeDialog.addEventListener('close', () => {
    showRecipeTab.hidden = false;
    showShoppingListTab.hidden = false;
  });

  shoppingListDialog.addEventListener('close', () => {
    showRecipeTab.hidden = false;
    showShoppingListTab.hidden = false;
  });

  document.getElementById('generate-week-btn').addEventListener('click', () => {
    generateWeekMeals();
  });

  document.getElementById('planner-week-nav').addEventListener('click', event => {
    const button = event.target.closest('button[data-step]');
    if (button) movePlannerWeek(button.dataset.step);
  });

  document.getElementById('ingredient-swap-form').addEventListener('submit', submitCustomSubstitute);
  document.getElementById('close-ingredient-swap-dialog').addEventListener('click', () => {
    document.getElementById('ingredient-swap-dialog').close();
  });

  setupExtraForms();


  const copyDayDialog = document.getElementById('copy-day-dialog');
  document.getElementById('copy-day-confirm-btn').addEventListener('click', copyDayToSelectedDays);
  document.getElementById('copy-day-cancel-btn').addEventListener('click', () => copyDayDialog.close());

  document.getElementById('shopping-list').addEventListener('change', event => {
    const checkbox = event.target.closest('.shopping-item-checkbox');
    if (!checkbox) return;
    setShoppingChecked(checkbox.dataset.key, checkbox.checked);
    const listItem = checkbox.closest('.shopping-item');
    listItem.classList.toggle('is-checked', checkbox.checked);
    listItem.querySelector('span').textContent = formatShoppingItem(lastShoppingList.items.find(item => item.key === checkbox.dataset.key));
    renderShoppingSummary();
  });

  document.getElementById('refresh-week-btn').addEventListener('click', () => {
    refreshCurrentWeek();
  });

  document.getElementById('shopping-list-scope').addEventListener('change', () => {
    refreshShoppingListPreview();
  });

  document.getElementById('daily-recipe-day').addEventListener('change', () => {
    buildPlanAndShoppingList();
  });

  document.getElementById('close-meal-replace-dialog').addEventListener('click', () => {
    mealReplaceDialog.close();
  });

  mealReplaceDialog.addEventListener('click', event => {
    if (event.target === mealReplaceDialog) mealReplaceDialog.close();
  });

  document.getElementById('close-recipe-dialog').addEventListener('click', () => {
    setRecipeDrawerOpen(false);
  });

  document.getElementById('close-shopping-list-dialog').addEventListener('click', () => {
    setDrawerOpen(null);
  });

  document.getElementById('recipe-preview-close-btn').addEventListener('click', () => {
    document.getElementById('recipe-preview-dialog').close();
  });

  document.getElementById('recipe-preview-edit-btn').addEventListener('click', () => {
    const dialog = document.getElementById('recipe-preview-dialog');
    const recipe = readRecipes().find(item => sameRecipeName(item, dialog.dataset.recipeName));
    if (!recipe) return;
    dialog.close();
    openRecipesHub('editor');
    openRecipeEditor({ recipe });
  });

  document.getElementById('recipe-plan-add-btn').addEventListener('click', () => {
    const dialog = document.getElementById('recipe-preview-dialog');
    const added = addRecipeToPlan(dialog.dataset.recipeName, document.getElementById('recipe-plan-day').value, document.getElementById('recipe-plan-meal').value);
    if (added) dialog.close();
  });

  document.getElementById('recipe-preview-delete-btn').addEventListener('click', async () => {
    const dialog = document.getElementById('recipe-preview-dialog');
    const deleted = await deleteRecipe(dialog.dataset.recipeName);
    if (deleted) dialog.close();
  });

  // Zakładki centrum przepisów (kliknięcie i strzałki w lewo/prawo).
  document.querySelector('.hub-tabs').addEventListener('click', event => {
    const tab = event.target.closest('[data-hub-tab]');
    if (!tab) return;
    openRecipeHubTab(tab.dataset.hubTab);
  });
  document.querySelector('.hub-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const current = RECIPE_HUB_TABS.findIndex(name => document.getElementById(`hub-tab-${name}`).getAttribute('aria-selected') === 'true');
    const next = RECIPE_HUB_TABS[(current + (event.key === 'ArrowRight' ? 1 : RECIPE_HUB_TABS.length - 1)) % RECIPE_HUB_TABS.length];
    openRecipeHubTab(next);
    document.querySelector('.hub-tabs [aria-selected="true"]').focus();
  });

  ['recipe-search', 'recipe-type-filter', 'recipe-sort'].forEach(id => {
    document.getElementById(id).addEventListener(id === 'recipe-search' ? 'input' : 'change', renderRecipeDrawer);
  });

  document.getElementById('saved-recipe-list').addEventListener('click', event => {
    const row = recipeRows[Number(event.target.closest('.recipe-item[data-row]')?.dataset.row)];
    if (row) openRecipePreview(row.recipe, { saved: row.saved });
  });

  document.getElementById('meal-replace-search').addEventListener('input', filterMealReplacements);

}

document.addEventListener('DOMContentLoaded', async () => {
  const freshIndex = await fetchFreshIndex();
  if (freshIndex) window.PLANNER_DATA_RECIPES = freshIndex;
  setupForm();
  setupSaveOnLeave();
  setupSync();
});
