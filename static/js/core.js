// Czysta logika planera (bez DOM i localStorage) - współdzielona przez app.js i testy w tests/tests.html.

const MEAL_TYPES = ['śniadanie', 'lunch', 'obiad', 'kolacja'];
const DAYS = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];
const RECIPE_TYPE_FILES = {
  'śniadanie': 'sniadanie',
  lunch: 'lunch',
  obiad: 'obiad',
  kolacja: 'kolacja',
  deser: 'deser',
  napój: 'napoj'
};
// Wewnętrzny klucz 'lunch' zostaje (zapisane dane i nazwy plików), w interfejsie pokazujemy „II śniadanie”.
const RECIPE_TYPE_LABELS = {
  'śniadanie': 'Śniadanie',
  lunch: 'II śniadanie',
  obiad: 'Obiad',
  kolacja: 'Kolacja',
  deser: 'Deser',
  napój: 'Napój / koktajl'
};
const MACRO_FIELDS = ['protein', 'fat', 'carbs'];
const MACRO_LABELS = { protein: 'B', fat: 'T', carbs: 'W' };
const PORTION_OPTIONS = [0.5, 1, 1.5, 2, 3];
const BACKUP_FORMAT = 'planner-zywieniowy-backup';
const BACKUP_VERSION = 1;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function recipeTypeLabel(type) {
  return RECIPE_TYPE_LABELS[type] || String(type ?? '');
}

// Treść pliku recipes-index.js („window.PLANNER_DATA_RECIPES = [...];”) -> lista przepisów albo null.
function parseRecipeIndexScript(text) {
  const source = String(text || '');
  const start = source.indexOf('[');
  const end = source.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  try {
    const list = JSON.parse(source.slice(start, end + 1));
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

function normalizeRecipeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl-PL');
}

function sameRecipeName(a, b) {
  const nameA = typeof a === 'string' ? a : a?.name;
  const nameB = typeof b === 'string' ? b : b?.name;
  return normalizeRecipeName(nameA) === normalizeRecipeName(nameB);
}

function recipeTime(recipe, field) {
  const time = Date.parse(recipe?.[field] || '');
  return Number.isFinite(time) ? time : 0;
}

function slugifyRecipeName(name) {
  return name
    .toLocaleLowerCase('pl-PL')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'przepis';
}

function recipeFileName(recipe) {
  const typeSlug = RECIPE_TYPE_FILES[recipe.type] || 'inne';
  return `${typeSlug}_${slugifyRecipeName(recipe.name)}.json`;
}

function getIsoWeek(entryDate) {
  const date = new Date(Date.UTC(entryDate.getFullYear(), entryDate.getMonth(), entryDate.getDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return { year: date.getUTCFullYear(), week };
}

function getLocalDateKey(date) {
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return offsetDate.toISOString().slice(0, 10);
}

// ---------- Składniki i ilości ----------

function parseShoppingAmount(rawAmount) {
  const value = String(rawAmount || '').trim();
  const match = value.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!match) return { raw: value || 'ilość według potrzeb' };

  const quantity = Number(match[1].replace(',', '.'));
  const rawUnit = match[2].trim().toLocaleLowerCase('pl-PL').replace(/\.$/, '');
  const units = {
    g: { unit: 'g', multiplier: 1 }, gram: { unit: 'g', multiplier: 1 }, gramy: { unit: 'g', multiplier: 1 }, gramów: { unit: 'g', multiplier: 1 },
    kg: { unit: 'g', multiplier: 1000 }, kilogram: { unit: 'g', multiplier: 1000 }, kilogramy: { unit: 'g', multiplier: 1000 }, kilogramów: { unit: 'g', multiplier: 1000 },
    ml: { unit: 'ml', multiplier: 1 }, mililitr: { unit: 'ml', multiplier: 1 }, mililitry: { unit: 'ml', multiplier: 1 }, mililitrów: { unit: 'ml', multiplier: 1 },
    l: { unit: 'ml', multiplier: 1000 }, litr: { unit: 'ml', multiplier: 1000 }, litry: { unit: 'ml', multiplier: 1000 }, litrów: { unit: 'ml', multiplier: 1000 },
    szt: { unit: 'szt.', multiplier: 1 }, sztuka: { unit: 'szt.', multiplier: 1 }, sztuki: { unit: 'szt.', multiplier: 1 }, sztuk: { unit: 'szt.', multiplier: 1 }
  };
  const normalized = units[rawUnit];
  if (!normalized || !Number.isFinite(quantity)) return { raw: value };
  return { quantity: quantity * normalized.multiplier, unit: normalized.unit };
}

function formatShoppingQuantity(quantity, unit) {
  let displayQuantity = quantity;
  let displayUnit = unit;
  if (unit === 'g' && quantity >= 1000) {
    displayQuantity = quantity / 1000;
    displayUnit = 'kg';
  } else if (unit === 'ml' && quantity >= 1000) {
    displayQuantity = quantity / 1000;
    displayUnit = 'l';
  }
  const formatted = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(displayQuantity);
  return `${formatted} ${displayUnit}`;
}

function scaleIngredientAmount(amount, factor) {
  const parsed = parseShoppingAmount(amount);
  if (!parsed.unit || factor === 1) return String(amount || '');
  return formatShoppingQuantity(parsed.quantity * factor, parsed.unit);
}

function parseReplacements(raw) {
  if (!raw.trim()) return [];
  return raw
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const index = line.indexOf('-');
      if (index === -1) return { ingredient: line, options: [] };
      return {
        ingredient: line.slice(0, index).trim(),
        options: line.slice(index + 1).split(',').map(v => v.trim()).filter(Boolean)
      };
    });
}

// Odmiany i synonimy sprowadzane do jednej nazwy, żeby lista zakupów sumowała te same produkty.
const INGREDIENT_ALIASES = {
  banany: 'banan',
  jajka: 'jajko',
  jaja: 'jajko',
  jajo: 'jajko',
  pomidory: 'pomidor',
  ogórki: 'ogórek',
  marchewka: 'marchew',
  marchewki: 'marchew',
  cebule: 'cebula',
  jabłka: 'jabłko',
  owsianka: 'płatki owsiane',
  'płatki owsiane górskie': 'płatki owsiane',
  'filet z kurczaka': 'kurczak',
  'pierś z kurczaka': 'kurczak'
};

function canonicalIngredientName(name) {
  const cleaned = String(name || '').trim().replace(/\s+/g, ' ');
  const key = cleaned.toLocaleLowerCase('pl-PL');
  return INGREDIENT_ALIASES[key] || cleaned;
}

function ingredientKey(name) {
  return canonicalIngredientName(name).toLocaleLowerCase('pl-PL');
}

// Nazwy łączone tylko na liście zakupów (przepisy zostają bez zmian). Klucze małymi literami i bez przecinków.
// Celowo osobno: świeże i suszone lub mrożone, różne rodzaje soli (biała, himalajska),
// cukru (biały, trzcinowy), mleka (procent tłuszczu, roślinne), twarogu, pieprzu czy musztardy.
const SHOPPING_ALIASES = {
  jajko: 'jajka',
  'jaja kurze całe': 'jajka',
  'mleczko kokosowe': 'mleko kokosowe',
  'mleko kokosowe surowe': 'mleko kokosowe',
  indyk: 'pierś z indyka',
  'ogórek kwaszony': 'ogórki kiszone',
  'ogórki kwaszone': 'ogórki kiszone',
  'ogórek kiszony': 'ogórki kiszone',
  'ogórek konserwowy': 'ogórki konserwowe',
  borówka: 'borówka amerykańska',
  'ziemniaki późne': 'ziemniaki',
  'sałata zielona liście': 'sałata',
  'sól himalajska sante': 'sól himalajska',
  'len nasiona': 'siemię lniane',
  'siemię lniane sante': 'siemię lniane',
  'dynia pestki łuskane': 'pestki dyni',
  'słonecznik nasiona łuskane': 'pestki słonecznika',
  'mąka pszenna typ': 'mąka pszenna',
  'mąka żytnia typ': 'mąka żytnia'
};

function shoppingName(name) {
  const canonical = canonicalIngredientName(name);
  return SHOPPING_ALIASES[shoppingWords(canonical)] || canonical;
}

// „jaja kurze, całe” i „Jaja kurze całe” to ten sam produkt.
function shoppingWords(name) {
  return name.toLocaleLowerCase('pl-PL')
    // Procent tłuszczu rozróżnia produkty: „3,2 %”, „3.2% tłuszczu” i „2,0%” sprowadzamy do „3.2%” i „2%”.
    .replace(/(\d+)(?:[.,](\d+))?\s*%(\s*tłuszczu)?/g, (_, whole, fraction = '') => `${whole}${fraction.replace(/0+$/, '') ? `.${fraction.replace(/0+$/, '')}` : ''}%`)
    .replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

// Mleko musi mieć podany procent tłuszczu. Napoje roślinne rozróżnia sama nazwa.
function isMilkWithoutFat(name) {
  const words = shoppingWords(String(name || ''));
  return /(^|\s)mleko(\s|$)/.test(words) && !/\d%/.test(words) && !/kokos|migdał|owsian|soj|ryżow|orzech|roślin/.test(words);
}

function shoppingKey(name) {
  return shoppingWords(shoppingName(name));
}

const SHOPPING_CATEGORIES = [
  { name: 'Warzywa i owoce', keywords: ['banan', 'truskaw', 'jabł', 'gruszk', 'malin', 'borówk', 'jagod', 'cytryn', 'pomarańcz', 'awokado', 'brokuł', 'marchew', 'pomidor', 'ogór', 'cebul', 'czosn', 'papryk', 'sałat', 'szpinak', 'cukini', 'ziemniak', 'kapust', 'kalafior', 'por', 'seler', 'pietruszk', 'dyni', 'dynia', 'owoc', 'warzyw', 'grzyb', 'pieczark', 'rukol', 'fasolk', 'kukurydz', 'szczypior', 'rzodkiew', 'burak', 'imbir', 'śliwk', 'ananas', 'kiwi', 'koper', 'koperk', 'włoszczyzn', 'passat', 'oliwk', 'batat'] },
  { name: 'Nabiał i jajka', keywords: ['mleko', 'jogurt', 'ser', 'twaróg', 'twarog', 'kefir', 'śmietan', 'smietan', 'masło', 'maslo', 'jajk', 'jaja', 'skyr', 'mozzarell', 'feta', 'maślank', 'twaroż'] },
  { name: 'Mięso i ryby', keywords: ['kurczak', 'indyk', 'wołow', 'wieprzow', 'szynk', 'boczek', 'łosoś', 'losos', 'tuńczyk', 'tunczyk', 'dorsz', 'ryba', 'mięso', 'mieso', 'krewet', 'kiełbas', 'parówk', 'pstrąg', 'schab', 'makrel'] },
  { name: 'Pieczywo i zboża', keywords: ['chleb', 'bułk', 'płatki', 'platki', 'owsian', 'ryż', 'ryz', 'makaron', 'kasz', 'mąka', 'maka', 'tortill', 'otręby', 'musli', 'granol', 'quinoa', 'kajzerk', 'komos'] },
  { name: 'Tłuszcze, orzechy i nasiona', keywords: ['olej', 'oliwa', 'orzech', 'migdał', 'migdal', 'nasion', 'pestk', 'siemi', 'chia', 'sezam', 'masło orzechowe', 'masło migdałowe', 'tahini'] },
  { name: 'Przyprawy i dodatki', keywords: ['sól', 'sol', 'pieprz', 'cynamon', 'kakao', 'przypraw', 'zioł', 'bazyli', 'oregano', 'kurkum', 'papryka słodka', 'papryka ostra', 'papryka wędzona', 'czosnek granulowany', 'majeran', 'tymian', 'liść laurowy', 'czarnuszk', 'majonez', 'bulion', 'ksylitol', 'erytrytol', 'miód', 'miod', 'cukier', 'syrop', 'ocet', 'musztard', 'ketchup', 'sos', 'wanili', 'proszek', 'drożdż'] },
  { name: 'Słodycze i bakalie', keywords: ['czekolad', 'dżem', 'herbatnik', 'rodzyn', 'żurawin', 'wiórk', 'jagody goji'] },
  { name: 'Napoje', keywords: ['napój ryżowy', 'napój', 'napoj', 'sok', 'woda', 'kawa', 'herbat'] }
];
const OTHER_CATEGORY = 'Inne';

// Kolejność dopasowania: całe frazy ("masło orzechowe"), potem pierwsze słowo nazwy
// (w polskich nazwach zwykle rzeczownik: "napój owsiany"), na końcu dowolne słowo.
function categorizeIngredient(name) {
  const key = shoppingKey(name);
  const words = key.split(/[\s,()-]+/).filter(Boolean);
  const passes = [
    keyword => keyword.includes(' ') && key.includes(keyword),
    keyword => !keyword.includes(' ') && Boolean(words[0]?.startsWith(keyword)),
    keyword => !keyword.includes(' ') && words.some(word => word.startsWith(keyword))
  ];
  for (const matches of passes) {
    const category = SHOPPING_CATEGORIES.find(entry => entry.keywords.some(matches));
    if (category) return category.name;
  }
  return OTHER_CATEGORY;
}

function categoryOrder(name) {
  const index = SHOPPING_CATEGORIES.findIndex(category => category.name === name);
  return index === -1 ? SHOPPING_CATEGORIES.length : index;
}

function normalizePortion(value) {
  const portion = Number(value);
  return Number.isFinite(portion) && portion > 0 && portion <= 20 ? portion : 1;
}

function getPortion(portions, day, meal) {
  return normalizePortion(portions?.[day]?.[meal]);
}

function formatPortion(portion) {
  return new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(portion);
}

// selectedByDay: { dzień: { posiłek: przepis | null } }, portions: { dzień: { posiłek: liczba } }.
function buildShoppingItems(selectedByDay, days, portions = {}) {
  const shoppingMap = new Map();
  let ingredientEntries = 0;

  days.forEach(day => {
    Object.entries(selectedByDay[day] || {}).forEach(([meal, recipe]) => {
      if (!recipe) return;
      const factor = getPortion(portions, day, meal);
      (recipe.ingredients || []).forEach(item => {
        const displayName = shoppingName(item.name) || 'Składnik bez nazwy';
        const key = shoppingKey(displayName);
        if (!shoppingMap.has(key)) {
          shoppingMap.set(key, { key, name: displayName, category: categorizeIngredient(displayName), totals: new Map(), invalidAmountCount: 0 });
        }

        const entry = shoppingMap.get(key);
        const amount = parseShoppingAmount(item.amount);
        if (amount.unit) {
          entry.totals.set(amount.unit, (entry.totals.get(amount.unit) || 0) + amount.quantity * factor);
        } else {
          entry.invalidAmountCount += 1;
        }
        ingredientEntries += 1;
      });
    });
  });

  const items = Array.from(shoppingMap.values()).sort((first, second) =>
    categoryOrder(first.category) - categoryOrder(second.category) || first.name.localeCompare(second.name, 'pl'));
  return { items, ingredientEntries };
}

// Zaznaczenie „kupione” pamięta ilość: { g: 200 }. Starsze zaznaczenia (true) jej nie mają.
function isShoppingItemBought(item, mark) {
  if (!mark) return false;
  if (mark === true) return true;
  return Array.from(item.totals).every(([unit, quantity]) => quantity <= (Number(mark[unit]) || 0) + 0.01);
}

// Dopisek, gdy po zakupie potrzeba więcej niż kupiono.
function describeBoughtAmount(item, mark) {
  if (!mark || mark === true || isShoppingItemBought(item, mark)) return '';
  const amounts = Object.entries(mark).map(([unit, quantity]) => formatShoppingQuantity(quantity, unit));
  return amounts.length ? ` (kupione wcześniej: ${amounts.join(' + ')})` : '';
}

function formatShoppingItem(item) {
  const amounts = [
    ...Array.from(item.totals, ([unit, quantity]) => formatShoppingQuantity(quantity, unit)),
    ...(item.invalidAmountCount ? ['uzupełnij miarę w przepisie (g, kg, ml, l lub szt.)'] : [])
  ];
  return `${item.name}${isMilkWithoutFat(item.name) ? ' (uzupełnij % tłuszczu w przepisie)' : ''}: ${amounts.join(' + ')}`;
}

function groupShoppingItems(items) {
  const groups = [];
  items.forEach(item => {
    let group = groups.find(entry => entry.category === item.category);
    if (!group) {
      group = { category: item.category, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  });
  return groups;
}

// ---------- Kalorie i makroskładniki ----------

function emptyNutrition() {
  return { calories: 0, protein: 0, fat: 0, carbs: 0 };
}

function recipeNutrition(recipe, factor = 1) {
  const nutrition = emptyNutrition();
  if (!recipe) return nutrition;
  nutrition.calories = (Number(recipe.calories) || 0) * factor;
  MACRO_FIELDS.forEach(field => {
    nutrition[field] = (Number(recipe[field]) || 0) * factor;
  });
  return nutrition;
}

function hasMacros(recipe) {
  return MACRO_FIELDS.some(field => Number(recipe?.[field]) > 0);
}

// meals: { posiłek: przepis | null }, eatenMeals: { posiłek: true }, portions: { posiłek: liczba }.
function summarizeDay(meals, eatenMeals = {}, portions = {}) {
  const planned = emptyNutrition();
  const eaten = emptyNutrition();
  Object.entries(meals || {}).forEach(([meal, recipe]) => {
    if (!recipe) return;
    const nutrition = recipeNutrition(recipe, normalizePortion(portions?.[meal]));
    Object.keys(planned).forEach(field => {
      planned[field] += nutrition[field];
      if (eatenMeals?.[meal]) eaten[field] += nutrition[field];
    });
  });
  Object.keys(planned).forEach(field => {
    planned[field] = Math.round(planned[field]);
    eaten[field] = Math.round(eaten[field]);
  });
  return { planned, eaten };
}

// Podsumowanie tygodnia. Średnia jest liczona z planu i tylko z dni, które mają posiłki.
function summarizeWeek(selectedByDay, eaten = {}, portions = {}) {
  const week = { plannedMeals: 0, eatenMeals: 0, plannedCalories: 0, eatenCalories: 0, averageCalories: 0 };
  let days = 0;
  DAYS.forEach(day => {
    const meals = Object.keys(selectedByDay?.[day] || {}).filter(meal => selectedByDay[day][meal]);
    if (!meals.length) return;
    days++;
    const summary = summarizeDay(selectedByDay[day], eaten?.[day], portions?.[day]);
    week.plannedMeals += meals.length;
    week.eatenMeals += meals.filter(meal => eaten?.[day]?.[meal]).length;
    week.plannedCalories += summary.planned.calories;
    week.eatenCalories += summary.eaten.calories;
  });
  if (days) week.averageCalories = Math.round(week.plannedCalories / days);
  return week;
}

function formatMacros(nutrition) {
  return MACRO_FIELDS.map(field => `${MACRO_LABELS[field]} ${Math.round(Number(nutrition?.[field]) || 0)} g`).join(' · ');
}

// ---------- Kopia zapasowa ----------

function isPlannerStorageKey(key) {
  return typeof key === 'string' && (key.startsWith('planner_premium_') || key.startsWith('planner-'));
}

function plannerStorageKeys(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (isPlannerStorageKey(key)) keys.push(key);
  }
  return keys.sort();
}

function createBackup(storage, now = new Date()) {
  const data = {};
  plannerStorageKeys(storage).forEach(key => {
    data[key] = storage.getItem(key);
  });
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) return { ok: false, error: 'Plik nie zawiera kopii zapasowej planera.' };
  if (backup.format !== BACKUP_FORMAT) return { ok: false, error: 'To nie jest kopia zapasowa Planera żywieniowego.' };
  if (!Number.isInteger(backup.version) || backup.version > BACKUP_VERSION) return { ok: false, error: 'Nieobsługiwana wersja kopii zapasowej.' };
  if (!backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) return { ok: false, error: 'Kopia zapasowa nie zawiera danych.' };
  const keys = Object.keys(backup.data);
  if (keys.some(key => !isPlannerStorageKey(key) || typeof backup.data[key] !== 'string')) {
    return { ok: false, error: 'Kopia zapasowa zawiera nieprawidłowe dane.' };
  }
  return { ok: true, keys };
}

// Zastępuje wszystkie dane planera danymi z kopii. Zwraca liczbę przywróconych kluczy.
function restoreBackup(storage, backup) {
  const validation = validateBackup(backup);
  if (!validation.ok) throw new Error(validation.error);
  plannerStorageKeys(storage).forEach(key => storage.removeItem(key));
  validation.keys.forEach(key => storage.setItem(key, backup.data[key]));
  return validation.keys.length;
}

// Eksport i import działają osobno dla bazy przepisów i dla planu. Stare, wspólne kopie mają obie części.
const RECIPE_BASE_KEY = 'planner_premium_recipes_v1';
const RECIPE_STORAGE_KEYS = [RECIPE_BASE_KEY, 'planner_premium_deleted_recipes_v1', 'planner_premium_recipes_replaced_v1', 'planner_premium_pdf_scan_v1'];

// Część kopii: 'recipes' - sama baza przepisów, 'plan' - wszystko poza przepisami.
function backupPart(backup, scope) {
  const data = Object.fromEntries(Object.entries(backup.data)
    .filter(([key]) => (scope === 'recipes' ? key === RECIPE_BASE_KEY : !RECIPE_STORAGE_KEYS.includes(key))));
  return { ...backup, scope, data };
}

// Przepisy z planu tygodnia (zapisane w nim w całości), których nie ma w bazie.
function missingPlanRecipes(draft, recipes) {
  const missing = [];
  Object.values(draft?.meals || {}).forEach(day => Object.values(day || {}).forEach(meal => {
    if (!meal?.name || !Array.isArray(meal.ingredients)) return;
    if (![...recipes, ...missing].some(recipe => sameRecipeName(recipe, meal))) missing.push(meal);
  }));
  return missing;
}

// ---------- Kopiowanie planu ----------

// Zwraca { dzień: { posiłek: { name, portion } } } tylko dla przepisów, które nadal istnieją.
// Nazwy dań z zapisanego tygodnia.
function weekRecipeNames(week) {
  return Object.values(week?.meals || {}).flatMap(day => Object.values(day || {}).map(meal => meal?.name)).filter(Boolean);
}

// Losuje danie do posiłku. used: { week, day } - dania już zaplanowane, avoid - dania, które lepiej pominąć (np. z poprzedniego tygodnia).
// Gdy przepisów jest za mało, warunki są kolejno łagodzone; w obrębie dnia danie nigdy się nie powtarza.
function pickMealRecipe(recipes, meal, { week = new Set(), day = new Set(), avoid = new Set() } = {}, random = Math.random) {
  const free = recipes.filter(recipe => !day.has(recipe.name));
  const matching = free.filter(recipe => recipe.type === meal);
  const newInWeek = matching.filter(recipe => !week.has(recipe.name));
  const candidates = [newInWeek.filter(recipe => !avoid.has(recipe.name)), newInWeek, matching, free].find(list => list.length) || [];
  return candidates.length ? candidates[Math.floor(random() * candidates.length)] : null;
}

function planFromArchive(archive, recipes) {
  const plan = {};
  let skipped = 0;
  DAYS.forEach(day => {
    MEAL_TYPES.forEach(meal => {
      const name = archive?.meals?.[day]?.[meal]?.name;
      if (!name) return;
      const recipe = recipes.find(item => sameRecipeName(item, name));
      if (!recipe) {
        skipped++;
        return;
      }
      if (!plan[day]) plan[day] = {};
      const swaps = archive.swaps?.[day]?.[meal];
      plan[day][meal] = { name: recipe.name, portion: getPortion(archive.portions, day, meal), ...(swaps ? { swaps } : {}) };
    });
  });
  return { plan, skipped };
}

function copyDayPlan(plan, fromDay, toDays) {
  const result = JSON.parse(JSON.stringify(plan || {}));
  const source = result[fromDay] || {};
  toDays.filter(day => day !== fromDay).forEach(day => {
    result[day] = JSON.parse(JSON.stringify(source));
  });
  return result;
}

// ---------- Pomiary ciała i dziennik dnia ----------

// Kolejność pól = kolejność w oknie pomiaru. Dawne „Brzuch” (belly) i „Udo” (thigh) to teraz pas i prawe udo.
const CIRCUMFERENCE_FIELDS = [
  { field: 'neck', label: 'Szyja', genitive: 'szyi', color: '#5ab8ff' },
  { field: 'arm', label: 'Lewe ramię', genitive: 'lewego ramienia', color: '#a78bfa' },
  { field: 'bust', label: 'Biust', genitive: 'biustu', color: '#ff6edb' },
  { field: 'waist', label: 'Talia', genitive: 'talii', color: '#ffb74d' },
  { field: 'belly', label: 'Pas (pępek)', genitive: 'pasa', color: '#ff6b6b' },
  { field: 'hips', label: 'Biodra', genitive: 'bioder', color: '#52e5d1' },
  { field: 'thigh', label: 'Udo (prawe)', genitive: 'prawego uda', color: '#b8f34a' },
  { field: 'calf', label: 'Łydka (lewa)', genitive: 'lewej łydki', color: '#f5f07a' }
];

const DAY_FACTORS = [
  { field: 'period', label: 'Miesiączka', icon: '🩸' },
  { field: 'stress', label: 'Stres', icon: '😣' },
  { field: 'sleep', label: 'Problemy ze snem', icon: '😴' }
];

function getWeightEntryDate(entry) {
  return entry.timestamp
    ? new Date(entry.timestamp)
    : new Date(`${entry.date}T00:00:00`);
}

function measurementValue(entry, field) {
  const value = Number(entry?.[field]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function roundChange(value) {
  return Math.round(value * 100) / 100;
}

function sortedMeasurements(entries, field) {
  return (Array.isArray(entries) ? entries : [])
    .map(entry => ({ date: getWeightEntryDate(entry), value: measurementValue(entry, field) }))
    .filter(item => item.value !== null && !Number.isNaN(item.date.getTime()))
    .sort((first, second) => first.date - second.date);
}

function getWeekStart(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

// Ubytek > 0 oznacza spadek wagi. Całkowity ubytek liczony od wpisu początkowego (najstarszego pomiaru).
// Tydzień: ostatni pomiar tygodnia względem ostatniego pomiaru poprzedniego tygodnia z wpisami
// (w pierwszym tygodniu – względem wpisu początkowego).
function summarizeWeightLoss(entries) {
  const sorted = sortedMeasurements(entries, 'value');
  if (!sorted.length) return null;
  const start = sorted[0];
  const latest = sorted[sorted.length - 1];
  const weeks = [];
  sorted.forEach(item => {
    const weekStart = getWeekStart(item.date);
    const startDate = getLocalDateKey(weekStart);
    const current = weeks[weeks.length - 1];
    if (current?.startDate === startDate) {
      current.last = item;
      current.count++;
      return;
    }
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weeks.push({ startDate, endDate: getLocalDateKey(weekEnd), ...getIsoWeek(weekStart), last: item, count: 1 });
  });

  let previous = start;
  const weekSummaries = weeks.map(week => {
    const summary = {
      startDate: week.startDate,
      endDate: week.endDate,
      year: week.year,
      week: week.week,
      count: week.count,
      value: week.last.value,
      loss: roundChange(previous.value - week.last.value)
    };
    previous = week.last;
    return summary;
  });

  const totalLoss = roundChange(start.value - latest.value);
  const spanWeeks = (latest.date - start.date) / (7 * 86400000);
  return {
    start,
    latest,
    totalLoss,
    weeks: weekSummaries,
    averageWeeklyLoss: spanWeeks >= 1 ? roundChange(totalLoss / spanWeeks) : null
  };
}

function formatWeightLoss(loss, unit = 'kg') {
  if (!Number.isFinite(loss) || Math.abs(loss) < 0.05) return `0.0 ${unit}`;
  return `${loss > 0 ? '↓' : '↑'} ${Math.abs(loss).toFixed(1)} ${unit}`;
}

// Notatka dnia: { trainings: [{ type, minutes?, note? }], period?, stress?, sleep?, other? } albo null, gdy pusta.
function normalizeDayNote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const trainings = (Array.isArray(raw.trainings) ? raw.trainings : [])
    .map(training => {
      const minutes = Math.round(Number(training?.minutes));
      const note = String(training?.note || '').trim();
      return {
        type: String(training?.type || '').trim(),
        ...(Number.isFinite(minutes) && minutes > 0 ? { minutes } : {}),
        ...(note ? { note } : {})
      };
    })
    .filter(training => training.type || training.minutes || training.note)
    .map(training => ({ ...training, type: training.type || 'Trening' }));

  const note = {};
  if (trainings.length) note.trainings = trainings;
  DAY_FACTORS.forEach(({ field }) => {
    if (raw[field] === true) note[field] = true;
  });
  const other = String(raw.other || '').trim();
  if (other) note.other = other;
  return Object.keys(note).length ? note : null;
}

function describeTraining(training) {
  return `${training.type}${training.minutes ? ` ${training.minutes} min` : ''}${training.note ? ` (${training.note})` : ''}`;
}

function describeDayNote(raw) {
  const note = normalizeDayNote(raw);
  if (!note) return '';
  const parts = [];
  if (note.trainings) parts.push(`🏋️ ${note.trainings.map(describeTraining).join(', ')}`);
  DAY_FACTORS.forEach(({ field, label, icon }) => {
    if (note[field]) parts.push(`${icon} ${label}`);
  });
  if (note.other) parts.push(`📝 ${note.other}`);
  return parts.join(' | ');
}
