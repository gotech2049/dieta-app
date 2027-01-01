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
const PORTION_OPTIONS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 7];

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

function getCurrentWeekMonday() {
  const today = new Date();
  const offset = today.getDay() === 0 ? -6 : 1 - today.getDay();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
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

// Zakres „To, co przede mną”: ahead = posiłki bez znaczka, used = zjedzone (✓), których składniki są już zużyte.
// Danie z ✕ albo zastąpione czymś spoza bazy nie jest ani tu, ani tu: jego składników nie trzeba kupować, a kupione zostały.
function splitMealsByMark(selectedByDay, { eaten = {}, skipped = {}, extras = {} } = {}) {
  const ahead = {};
  const used = {};
  Object.entries(selectedByDay || {}).forEach(([day, meals]) => Object.entries(meals || {}).forEach(([meal, recipe]) => {
    if (!recipe || skipped[day]?.[meal] || isMealReplaced(extras[day], meal)) return;
    const target = eaten[day]?.[meal] ? used : ahead;
    target[day] = { ...target[day], [meal]: recipe };
  }));
  return { ahead, used };
}

// Ile z kupionej ilości jeszcze jest, po odjęciu zużytej. Gdy nic nie zostało, produkt znów jest do kupienia.
function remainingBought(mark, used) {
  if (!mark || mark === true || !used) return mark;
  const rest = Object.entries(mark).map(([unit, quantity]) => [unit, Math.max(0, (Number(quantity) || 0) - (used.totals.get(unit) || 0))]);
  return rest.length && rest.every(([, quantity]) => quantity < 0.01) ? undefined : Object.fromEntries(rest.filter(([, quantity]) => quantity >= 0.01));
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

// Jedzenie spoza bazy przepisów z jednego dnia: { id: { name, calories, portion, meal, eaten } }.
// calories są na jedną porcję, a ich brak znaczy „nie wiadomo ile”. meal: zamiast którego posiłku (brak = dodatkowo).
// Zapisane jest od razu odhaczone, dlatego w danych jest tylko eaten: false.
const isExtraEaten = extra => extra.eaten !== false;
const extraCalories = extra => (Number(extra.calories) || 0) * normalizePortion(extra.portion ?? 1);
const mealExtras = (extras, meal) => Object.values(extras || {}).filter(extra => extra.meal === meal);
// Danie z planu jest zastąpione, więc samo już się nie liczy.
const isMealReplaced = (extras, meal) => mealExtras(extras, meal).length > 0;
// Posiłek jest zjedzony: danie z planu albo wszystko, co było zamiast niego.
const isMealEaten = (meal, eatenMeals, extras) => isMealReplaced(extras, meal) ? mealExtras(extras, meal).every(isExtraEaten) : Boolean(eatenMeals?.[meal]);

function sumExtras(extras) {
  const list = Object.values(extras || {});
  const eaten = list.filter(isExtraEaten);
  return {
    count: list.length,
    eaten: eaten.length,
    calories: Math.round(eaten.reduce((sum, item) => sum + extraCalories(item), 0)),
    macros: Object.fromEntries(MACRO_FIELDS.map(field => [field, eaten.reduce((sum, item) => sum + (Number(item[field]) || 0) * normalizePortion(item.portion ?? 1), 0)])),
    withoutMacros: eaten.filter(item => !MACRO_FIELDS.every(field => Number.isFinite(item[field]))).length,
    unknown: eaten.filter(item => !Number.isFinite(item.calories)).length
  };
}

// meals: { posiłek: przepis | null }, eatenMeals: { posiłek: true }, portions: { posiłek: liczba }, extras: jak w sumExtras.
function summarizeDay(meals, eatenMeals = {}, portions = {}, extras = {}) {
  const planned = emptyNutrition();
  const eaten = emptyNutrition();
  Object.entries(meals || {}).forEach(([meal, recipe]) => {
    if (!recipe) return;
    const nutrition = recipeNutrition(recipe, normalizePortion(portions?.[meal]));
    Object.keys(planned).forEach(field => {
      planned[field] += nutrition[field];
      if (eatenMeals?.[meal] && !isMealReplaced(extras, meal)) eaten[field] += nutrition[field];
    });
  });
  const added = sumExtras(extras);
  eaten.calories += added.calories;
  MACRO_FIELDS.forEach(field => { eaten[field] += added.macros[field]; });
  Object.keys(planned).forEach(field => {
    planned[field] = Math.round(planned[field]);
    eaten[field] = Math.round(eaten[field]);
  });
  return { planned, eaten };
}

// Podsumowanie tygodnia. Średnia jest liczona z planu i tylko z dni, które mają posiłki.
function summarizeWeek(selectedByDay, eaten = {}, portions = {}, { skipped = {}, extras = {} } = {}) {
  const week = { plannedMeals: 0, eatenMeals: 0, skippedMeals: 0, addedMeals: 0, plannedCalories: 0, eatenCalories: 0, averageCalories: 0 };
  let days = 0;
  DAYS.forEach(day => {
    const meals = Object.keys(selectedByDay?.[day] || {}).filter(meal => selectedByDay[day][meal]);
    const summary = summarizeDay(selectedByDay?.[day], eaten?.[day], portions?.[day], extras[day]);
    if (meals.length) days++;
    const slots = MEAL_TYPES.filter(meal => meals.includes(meal) || isMealReplaced(extras[day], meal));
    const added = Object.values(extras[day] || {}).filter(extra => !extra.meal); // dodatkowe pozycje też są posiłkami
    week.addedMeals += added.length;
    week.plannedMeals += slots.length + added.length;
    week.eatenMeals += slots.filter(meal => isMealEaten(meal, eaten?.[day], extras[day])).length + added.filter(isExtraEaten).length;
    week.skippedMeals += meals.filter(meal => skipped[day]?.[meal] && !isMealReplaced(extras[day], meal)).length;
    week.plannedCalories += summary.planned.calories;
    week.eatenCalories += summary.eaten.calories;
  });
  if (days) week.averageCalories = Math.round(week.plannedCalories / days);
  return week;
}

// Porównanie z planem, te same granice dla kalorii i makro. Ostatnia pomija drobne różnice w gramach.
const PLAN_OVER = 1.1; // tyle razy więcej niż w planie
const PLAN_UNDER = 0.75; // tyle razy mniej
const MACRO_MIN_GRAMS = 10;
const MACRO_OF = { protein: 'białka', fat: 'tłuszczu', carbs: 'węglowodanów' };

// Czy wszystko, co zjedzone, ma podane makro. Bez tego wiadomo najwyżej, że czegoś było za dużo.
const areMacrosKnown = (meals, eatenMeals, extras) => !sumExtras(extras).withoutMacros
  && Object.entries(meals || {}).every(([meal, recipe]) => !recipe || !eatenMeals?.[meal] || isMealReplaced(extras, meal) || hasMacros(recipe));

// [{ field, grams, over, under }] dla białka, tłuszczu i węglowodanów.
function compareMacros(planned, eaten, isKnown = true) {
  return MACRO_FIELDS.map(field => {
    const grams = Math.round(eaten[field] - planned[field]);
    const isBig = planned[field] > 0 && Math.abs(grams) >= MACRO_MIN_GRAMS;
    return { field, grams, over: isBig && eaten[field] > PLAN_OVER * planned[field], under: isBig && isKnown && eaten[field] < PLAN_UNDER * planned[field] };
  });
}

// Np. „12 g białka i 20 g tłuszczu”.
const joinWords = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} i ${list.at(-1)}` : list.join('');
const macroGrams = list => list.map(({ field, grams }) => `${Math.abs(grams)}\u00a0g ${MACRO_OF[field]}`);
// Np. „o 20 g tłuszczu więcej i o 30 g białka mniej”.
const macroDifference = list => [['over', 'więcej'], ['under', 'mniej']]
  .map(([key, word]) => [macroGrams(list.filter(item => item[key])), word]).filter(([grams]) => grams.length)
  .map(([grams, word]) => `o ${joinWords(grams)} ${word}`).join(', ');
const formatEatenMacro = (field, eaten, planned) => `${MACRO_LABELS[field]} ${eaten[field]} z ${planned[field]} g`;

// Makro całego tygodnia i średnia z planu na dzień, liczona jak przy kaloriach z dni, które mają posiłki.
function summarizeWeekMacros(selectedByDay, eaten = {}, portions = {}, extras = {}) {
  const total = { planned: emptyNutrition(), eaten: emptyNutrition(), average: emptyNutrition() };
  const days = DAYS.filter(day => Object.values(selectedByDay?.[day] || {}).some(Boolean)).length;
  DAYS.forEach(day => {
    const sum = summarizeDay(selectedByDay?.[day], eaten?.[day], portions?.[day], extras?.[day]);
    MACRO_FIELDS.forEach(field => { total.planned[field] += sum.planned[field]; total.eaten[field] += sum.eaten[field]; });
  });
  if (days) MACRO_FIELDS.forEach(field => { total.average[field] = Math.round(total.planned[field] / days); });
  return total;
}

function formatMacros(nutrition) {
  return MACRO_FIELDS.map(field => `${MACRO_LABELS[field]} ${Math.round(Number(nutrition?.[field]) || 0)} g`).join(' · ');
}

// Tylko te składniki, które ktoś wpisał przy jedzeniu spoza bazy, np. „B 3,5 g · W 20 g”.
function formatKnownMacros(extra, factor = 1) {
  return MACRO_FIELDS.filter(field => Number.isFinite(extra[field]))
    .map(field => `${MACRO_LABELS[field]} ${(extra[field] * factor).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} g`).join(' · ');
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
