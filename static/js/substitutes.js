// Zamienniki składników: wartości odżywcze, wspólne propozycje i przeliczanie dania. Bez dostępu do strony (DOM).
// Korzysta z core.js: shoppingKey, parseShoppingAmount, formatShoppingQuantity, MACRO_FIELDS.

// Orientacyjne wartości na 100 g produktu surowego: [kcal, białko, tłuszcz, węglowodany].
// Klucze takie jak na liście zakupów (shoppingKey): małe litery, bez przecinków.
const INGREDIENT_NUTRITION = {
  // Pieczywo i zboża
  'bułka pszenna zwykła': [277, 8.5, 2.9, 56], 'bułki grahamki': [258, 9, 1.7, 56], kajzerki: [295, 9, 3, 58],
  'chleb żytni': [225, 6, 1.5, 50], 'chleb tostowy pszenny': [265, 8, 4, 49], 'chleb pełnoziarnisty': [235, 9, 2.5, 47], 'tortilla pszenna': [310, 8, 7, 52],
  'wafle ryżowe': [385, 8, 3, 81], 'mąka pszenna': [345, 10.5, 1.4, 73], 'mąka pszenna biała uniwersalna': [346, 10, 1.2, 74], 'mąka żytnia': [325, 8, 1.7, 71], 'mąka owsiana': [380, 13, 7, 66],
  'płatki owsiane': [372, 12, 7, 68], 'płatki jaglane': [360, 10, 3, 73], 'płatki żytnie': [335, 10, 2, 74], 'musli z owocami suszonymi': [360, 9, 6, 68], 'otręby pszenne sante': [250, 16, 4.5, 58],
  'kasza gryczana niepalona': [343, 12.6, 3.1, 69], 'kasza bulgur': [345, 12, 1.5, 72], 'komosa ryżowa': [368, 14, 6, 64], 'ryż basmati': [350, 8, 0.8, 78], 'ryż brązowy': [350, 7.5, 2.5, 76],
  'makaron razowy świderki': [350, 13, 2.5, 66], 'makaron pełnoziarnisty świderki': [348, 13, 2.5, 66], 'makaron spaghetti': [355, 12, 1.5, 72], 'makaron ryżowy': [360, 7, 0.7, 81],
  // Mięso, ryby, białko roślinne
  kurczak: [99, 21.5, 1.3, 0], 'mięso z piersi kurczaka bez skóry': [99, 21.5, 1.3, 0], 'mięso z ud kurczaka bez skóry': [125, 18, 6, 0], 'mięso mielone z kurczaka': [143, 17.5, 8, 0],
  'pierś z indyka': [100, 22, 1.2, 0], 'indyk mięso mielone': [130, 19, 6, 0], 'mielona wołowina chuda': [150, 20.5, 7.5, 0], schab: [130, 21.5, 5, 0], tofu: [120, 12.5, 7, 2],
  'szynka delikatesowa z kurczaka': [100, 18, 2.5, 1.5], 'szynka z piersi kurczaka': [98, 19, 2, 1], 'szynka z indyka': [95, 18.5, 1.7, 1.2], 'parówki drobiowe': [220, 12, 18, 3],
  'tuńczyk w sosie własnym': [96, 21, 1.2, 0], 'pstrąg strumieniowy świeży': [97, 19.2, 2.1, 0], łosoś: [201, 20, 13.5, 0], 'łosoś wędzony': [162, 21.5, 8.4, 0], dorsz: [78, 17.7, 0.7, 0], 'makrela wędzona': [222, 20.7, 15.5, 0],
  // Nabiał, jajka i zamienniki roślinne
  jajka: [140, 12.5, 9.7, 0.6], 'mleko 2%': [50, 3.4, 2, 4.8], 'mleko 3.2%': [61, 3.3, 3.2, 4.7], 'mleko 0.5%': [38, 3.5, 0.5, 4.9], maślanka: [40, 3.4, 1.5, 4.7], 'kefir 2%': [51, 3.4, 2, 4.7],
  'mleko migdałowe niesłodzone': [14, 0.5, 1.1, 0.3], 'mleko kokosowe': [165, 1.6, 16, 3], 'napój owsiany': [45, 0.8, 1.3, 7.5], 'natumi - napój ryżowy': [55, 0.1, 1, 11.5], 'napój sojowy': [39, 3.3, 1.8, 2.2],
  'jogurt naturalny 2%': [60, 4.3, 2, 6.2], 'jogurt naturalny - skyr': [64, 12, 0, 4], 'jogurt grecki z pełnego mleka': [95, 9, 5, 3.7], 'jogurt sojowy naturalny': [50, 4, 2.3, 2.5],
  'serek śmietankowy naturalny': [240, 6, 23, 3.5], 'serek wiejski 2%': [80, 11.5, 2.2, 3], 'serek twarogowy cottage cheese': [98, 11.5, 4.5, 3], 'grani lekki twarożek': [80, 12, 2.5, 2.5], 'serek homogenizowany carrefour': [130, 7, 5, 14],
  'ser twarogowy chudy': [99, 19.8, 0.5, 3.5], 'ser twarogowy półtłusty': [133, 18.7, 4.7, 3.7], 'ser typu "feta"': [215, 17, 16, 1], mozzarella: [250, 18, 19, 1.5], 'ser gouda': [345, 25, 27, 0.5], 'ser parmezan': [392, 35.8, 26, 3.2], 'ser gorgonzola': [353, 21, 29, 1],
  // Warzywa i przetwory
  pomidor: [19, 0.9, 0.2, 4.1], 'pomidor koktajlowy': [20, 0.9, 0.2, 4.1], 'pomidory w puszce': [21, 1.2, 0.2, 4], passata: [32, 1.4, 0.2, 6], 'przecier pomidorowy mutti': [36, 1.6, 0.5, 5.5],
  ogórek: [14, 0.7, 0.1, 2.9], 'ogórki kiszone': [12, 1, 0.1, 1.9], 'ogórki konserwowe': [25, 0.5, 0.2, 5], cebula: [33, 1.4, 0.4, 6.9], czosnek: [152, 6.4, 0.5, 32.6], 'czosnek niedźwiedzi': [25, 2, 0.5, 4], por: [29, 2.2, 0.3, 5.7], szczypiorek: [34, 4.1, 0.8, 3.9],
  'papryka czerwona': [32, 1.3, 0.5, 6.6], 'papryka żółta': [32, 1, 0.3, 6.6], 'papryka chili': [40, 1.9, 0.4, 8.8], rzodkiewka: [19, 1, 0.2, 4.4], burak: [43, 1.8, 0.1, 9.5], marchew: [33, 1, 0.2, 8.7], 'seler naciowy': [17, 1, 0.2, 3.6], 'włoszczyzna krojona w paski mrożona': [35, 1.5, 0.3, 7.5],
  sałata: [16, 1.4, 0.2, 2.9], 'sałata lodowa': [14, 0.9, 0.1, 3], rukola: [25, 2.6, 0.7, 3.7], szpinak: [22, 2.6, 0.4, 3], 'kapusta pekińska': [16, 1.2, 0.2, 3.2], 'pietruszka liście': [49, 4.4, 0.4, 9], 'koper ogrodowy': [32, 2.8, 0.4, 6.1],
  brokuł: [34, 3, 0.4, 5.2], kalafior: [27, 2.4, 0.2, 5], 'fasolka szparagowa żółta surowa': [33, 2.4, 0.2, 7.6], cukinia: [17, 1.2, 0.2, 3.2], ziemniaki: [79, 1.9, 0.1, 18.3], bataty: [86, 1.6, 0.1, 20], 'kukurydza konserwowa': [95, 2.9, 1.2, 19],
  'oliwki czarne bez pestki': [160, 1, 16, 3], 'korzeń imbiru surowy': [80, 1.8, 0.8, 17.8], awokado: [169, 2, 15.3, 7.4], hummus: [240, 7.5, 17, 14],
  // Dodatki
  'bulion rosołowy': [8, 0.6, 0.4, 0.6], 'bulion warzywny': [5, 0.3, 0.1, 0.8], 'ketchup łagodny': [100, 1.2, 0.2, 23],
  'ocet balsamiczny': [88, 0.5, 0, 17], 'ocet jabłkowy': [21, 0, 0, 0.9], 'sok z cytryny': [22, 0.4, 0.2, 6.9],
  // Owoce
  banan: [97, 1, 0.3, 23.5], jabłko: [50, 0.4, 0.4, 12.1], gruszka: [58, 0.6, 0.2, 14.4], pomarańcza: [47, 0.9, 0.2, 11.3], kiwi: [60, 0.9, 0.5, 13.9], ananas: [55, 0.4, 0.2, 13.6], śliwki: [49, 0.6, 0.3, 11.7],
  'borówka amerykańska': [57, 0.7, 0.3, 14.5], 'czarne jagody': [51, 0.8, 0.6, 12.2], maliny: [43, 1.3, 0.3, 12], 'maliny mrożone': [43, 1.3, 0.3, 12], truskawki: [32, 0.7, 0.4, 7.2], 'truskawki mrożone': [32, 0.7, 0.4, 7.2],
  // Tłuszcze, orzechy, nasiona
  'oliwa z oliwek': [882, 0, 99.6, 0.2], 'olej rzepakowy': [884, 0, 100, 0], 'olej lniany': [884, 0, 100, 0], 'masło ekstra': [748, 0.7, 82.5, 0.7], majonez: [700, 1.3, 76, 3], 'majonez light': [290, 0.8, 27, 11],
  'masło orzechowe kremowe bez soli': [610, 26, 50, 14], tahini: [620, 20, 55, 18], 'masło migdałowe': [630, 21, 55, 14],
  'orzechy włoskie': [666, 16, 60.3, 18], 'orzechy laskowe': [666, 14.4, 63, 14.9], 'orzechy nerkowca': [580, 18, 46, 30], 'orzechy pekan': [710, 9.2, 72, 13.9], migdały: [604, 20, 52, 20.5], 'migdały płatki': [604, 20, 52, 20.5],
  'pestki dyni': [577, 24.5, 45.9, 18], 'pestki słonecznika': [584, 24.4, 43.7, 24.6], 'siemię lniane': [534, 18.3, 42, 29], 'nasiona chia': [486, 16.5, 30.7, 42], 'wiórki kokosowe': [640, 6, 63, 23],
  // Słodycze i bakalie
  'miód pszczeli': [324, 0.3, 0, 79.5], ksylitol: [240, 0, 0, 100], erytrytol: [0, 0, 0, 0], 'syrop klonowy': [260, 0, 0.1, 67], 'czekolada gorzka': [550, 7, 35, 48], 'czekolada gorzka dark 90% wawel': [600, 10, 52, 22], 'czekolada biała': [545, 6, 31, 60],
  'dżem wiśniowy niskosłodzony': [155, 0.4, 0.1, 38], 'dżem brzoskwiniowy niskosłodzony': [155, 0.4, 0.1, 38], 'żurawina suszona': [325, 0.2, 1.1, 82], rodzynki: [299, 2.6, 0.5, 74], 'jagody goji suszone': [350, 13, 1.5, 70], herbatniki: [437, 8.2, 11, 77]
};

// Waga jednej sztuki w gramach (część jadalna), gdy przepis podaje sztuki.
const PIECE_GRAMS = { banan: 120, jabłko: 170, gruszka: 150, pomarańcza: 200, kiwi: 75, marchew: 60, ogórek: 180, pomidor: 170, cebula: 100, jajka: 50, bataty: 250, ziemniaki: 90 };

// Bez przypraw, kakao, musztardy, czosnku i jajek: zamiana w tej samej ilości by się nie udała (np. jajko w cieście).
// Składnik z „from” można zastąpić każdym z „to”. Nazwy „to” takie jak w przepisach, żeby lista zakupów łączyła pozycje.
const SUBSTITUTE_GROUPS = [
  { from: ['kurczak', 'mięso z piersi kurczaka bez skóry', 'mięso z ud kurczaka bez skóry'], to: ['pierś z indyka', 'tofu', 'schab', 'dorsz'] },
  { from: ['indyk mięso mielone'], to: ['mięso mielone z kurczaka', 'mielona wołowina chuda', 'tofu'] },
  { from: ['szynka delikatesowa z kurczaka', 'szynka z piersi kurczaka', 'parówki drobiowe'], to: ['szynka z indyka', 'łosoś wędzony', 'hummus'] },
  { from: ['tuńczyk w sosie własnym'], to: ['łosoś wędzony', 'makrela wędzona', 'jajka'] },
  { from: ['pstrąg strumieniowy świeży'], to: ['łosoś', 'dorsz'] },
  { to: ['jogurt naturalny, 2% tłuszczu', 'jogurt naturalny - Skyr', 'jogurt grecki z pełnego mleka', 'jogurt sojowy naturalny'] },
  { from: ['mleko 2%', 'mleko 3.2%', 'mleko 0.5%', 'mleko migdałowe niesłodzone', 'napój owsiany', 'natumi - napój ryżowy'], to: ['mleko 2% tłuszczu', 'napój owsiany', 'mleko migdałowe, niesłodzone', 'napój sojowy'] },
  { from: ['maślanka'], to: ['kefir 2% tłuszczu', 'jogurt naturalny, 2% tłuszczu'] },
  { from: ['ser twarogowy chudy', 'ser twarogowy półtłusty', 'serek wiejski 2%', 'serek twarogowy cottage cheese', 'grani lekki twarożek', 'serek homogenizowany carrefour'], to: ['ser twarogowy chudy', 'ser twarogowy, półtłusty', 'serek wiejski, 2% tłuszczu', 'jogurt naturalny - Skyr'] },
  { from: ['ser typu "feta"', 'ser gouda', 'ser parmezan', 'ser gorgonzola'], to: ['ser typu "Feta"', 'mozzarella', 'ser gouda', 'ser, parmezan'] },
  { from: ['serek śmietankowy naturalny', 'masło ekstra'], to: ['serek śmietankowy, naturalny', 'hummus', 'awokado'] },
  { from: ['majonez', 'majonez light'], to: ['majonez light', 'jogurt naturalny, 2% tłuszczu', 'jogurt grecki z pełnego mleka'] },
  { from: ['borówka amerykańska', 'maliny', 'maliny mrożone', 'czarne jagody', 'truskawki', 'truskawki mrożone'], to: ['truskawki', 'maliny', 'borówka amerykańska', 'czarne jagody'] },
  { from: ['banan', 'jabłko', 'gruszka', 'pomarańcza', 'kiwi', 'ananas', 'śliwki'], to: ['jabłko', 'gruszka', 'banan', 'pomarańcza', 'kiwi'] },
  { from: ['orzechy włoskie', 'orzechy laskowe', 'orzechy nerkowca', 'orzechy pekan', 'migdały', 'migdały płatki'], to: ['orzechy włoskie', 'orzechy laskowe', 'migdały', 'orzechy nerkowca', 'pestki dyni'] },
  { from: ['pestki dyni', 'pestki słonecznika', 'siemię lniane'], to: ['pestki dyni', 'pestki słonecznika', 'siemię lniane', 'nasiona chia'] },
  { from: ['kasza gryczana niepalona', 'kasza bulgur', 'ryż basmati'], to: ['kasza bulgur', 'kasza gryczana, niepalona', 'ryż basmati', 'ryż brązowy', 'komosa ryżowa'] },
  { from: ['makaron razowy świderki', 'makaron pełnoziarnisty świderki', 'makaron spaghetti', 'makaron ryżowy'], to: ['makaron pełnoziarnisty, świderki', 'makaron spaghetti', 'makaron ryżowy', 'kasza bulgur'] },
  { from: ['ziemniaki'], to: ['bataty', 'kalafior'] },
  { from: ['bułka pszenna zwykła', 'bułki grahamki', 'kajzerki', 'chleb żytni', 'chleb tostowy pszenny'], to: ['chleb żytni', 'chleb pełnoziarnisty', 'bułki grahamki', 'wafle ryżowe'] },
  { from: ['mąka pszenna', 'mąka pszenna biała uniwersalna', 'mąka żytnia'], to: ['mąka pszenna biała, uniwersalna', 'mąka żytnia', 'mąka owsiana'] },
  { from: ['płatki owsiane', 'musli z owocami suszonymi'], to: ['płatki owsiane', 'płatki jaglane', 'płatki żytnie'] },
  { from: ['sałata', 'sałata lodowa', 'rukola', 'szpinak', 'kapusta pekińska'], to: ['sałata', 'rukola', 'szpinak', 'sałata lodowa', 'kapusta pekińska'] },
  { from: ['pomidor', 'pomidor koktajlowy', 'ogórek', 'papryka czerwona', 'papryka żółta', 'rzodkiewka'], to: ['pomidor', 'ogórek', 'papryka czerwona', 'rzodkiewka'] },
  { from: ['brokuł', 'kalafior', 'fasolka szparagowa żółta surowa'], to: ['brokuł', 'kalafior', 'cukinia', 'fasolka szparagowa żółta, surowa'] },
  { from: ['ogórki kiszone', 'ogórki konserwowe'], to: ['ogórki kiszone', 'ogórki konserwowe'] },
  { from: ['oliwa z oliwek', 'olej rzepakowy', 'olej lniany'], to: ['oliwa z oliwek', 'olej rzepakowy', 'olej lniany'] },
  { from: ['miód pszczeli', 'ksylitol'], to: ['miód pszczeli', 'ksylitol', 'erytrytol', 'syrop klonowy'] },
  { from: ['masło orzechowe kremowe bez soli'], to: ['masło migdałowe', 'tahini'] },
  { from: ['żurawina suszona', 'rodzynki', 'jagody goji suszone'], to: ['żurawina suszona', 'rodzynki'] },
  { from: ['dżem wiśniowy niskosłodzony', 'dżem brzoskwiniowy niskosłodzony'], to: ['maliny', 'truskawki', 'miód pszczeli'] },
  { from: ['tortilla pszenna', 'wafle ryżowe'], to: ['chleb pełnoziarnisty', 'chleb żytni', 'bułki grahamki'] },
  { from: ['otręby pszenne sante', 'herbatniki'], to: ['płatki owsiane', 'musli z owocami suszonymi'] },
  { to: ['cebula', 'por'] },
  { to: ['szczypiorek', 'koper ogrodowy', 'pietruszka, liście'] },
  { from: ['passata', 'przecier pomidorowy mutti', 'pomidory w puszce', 'ketchup łagodny'], to: ['passata', 'pomidory w puszce'] },
  { from: ['burak', 'marchew', 'seler naciowy', 'włoszczyzna krojona w paski mrożona', 'kukurydza konserwowa'], to: ['marchew', 'papryka czerwona', 'cukinia'] },
  { from: ['oliwki czarne bez pestki'], to: ['ogórki kiszone', 'awokado'] },
  { from: ['mleko kokosowe'], to: ['jogurt grecki z pełnego mleka', 'napój owsiany', 'mleko 2% tłuszczu'] },
  { from: ['wiórki kokosowe'], to: ['migdały, płatki', 'orzechy włoskie'] },
  { from: ['czekolada gorzka', 'czekolada gorzka dark 90% wawel', 'czekolada biała'], to: ['czekolada gorzka', 'czekolada biała'] },
  { to: ['bulion warzywny', 'bulion rosołowy'] },
  { from: ['ocet balsamiczny', 'ocet jabłkowy', 'sok z cytryny'], to: ['sok z cytryny', 'ocet jabłkowy'] }
];

function validNutrition(values) {
  return Array.isArray(values) && values.length === 4 && values.every(value => Number.isFinite(value) && value >= 0) ? values : null;
}

// Tabela i propozycje nie rozróżniają typu mąki („mąka pszenna, typ 500”), choć lista zakupów tak.
function withoutFlourType(name) {
  return shoppingKey(name).replace(/^(mąka .+) typ \d+$/, '$1');
}

function ingredientNutrition(name) {
  return INGREDIENT_NUTRITION[withoutFlourType(name)] || null;
}

// Gramatura składnika: mililitry liczymy jak gramy, sztuki według typowej wagi. null = nie wiadomo.
function ingredientGrams(item) {
  const { quantity, unit } = parseShoppingAmount(item.amount);
  if (unit === 'g' || unit === 'ml') return quantity;
  const piece = unit === 'szt.' ? PIECE_GRAMS[shoppingKey(item.name)] : null;
  return piece ? quantity * piece : null;
}

// Propozycje dla składnika: z przepisu, dodane przez użytkownika i ze wspólnej listy. custom: [{ name, nutrition }].
function substitutesFor(name, recipe, custom = []) {
  const key = shoppingKey(name);
  const sharedKey = withoutFlourType(name);
  const fromRecipe = (recipe?.replacements || []).filter(item => shoppingKey(item.ingredient) === key).flatMap(item => item.options || []);
  const shared = SUBSTITUTE_GROUPS.filter(group => (group.from || group.to.map(shoppingKey)).includes(sharedKey)).flatMap(group => group.to);
  const seen = new Set([key, sharedKey]);
  return [...custom.map(item => ({ ...item, custom: true })), ...[...fromRecipe, ...shared].map(option => ({ name: option }))]
    .filter(option => {
      const optionKey = shoppingKey(option.name);
      if (!optionKey || seen.has(optionKey)) return false;
      seen.add(optionKey);
      return true;
    })
    .map(option => ({ ...option, nutrition: validNutrition(option.nutrition) || ingredientNutrition(option.name) }));
}

// Zmiana wartości dania po zamianie: [kcal, białko, tłuszcz, węglowodany] albo null, gdy brakuje danych.
function substituteChange(item, substitute) {
  const grams = ingredientGrams(item);
  const from = ingredientNutrition(item.name);
  const to = validNutrition(substitute.nutrition) || ingredientNutrition(substitute.name);
  return grams !== null && from && to ? to.map((value, index) => (value - from[index]) * grams / 100) : null;
}

// Danie po zamianach. swaps: { klucz składnika: { name, nutrition } }. Oryginał zostaje bez zmian.
// approximate = wartości przeliczone, unknownNutrition = dla któregoś zamiennika zostały wartości oryginału.
function applySwaps(recipe, swaps) {
  if (!recipe || !swaps) return recipe;
  const change = [0, 0, 0, 0];
  const swapped = [];
  let unknownNutrition = false;
  const ingredients = (recipe.ingredients || []).map(item => {
    const swap = swaps[shoppingKey(item.name)];
    if (!swap?.name) return item;
    swapped.push(swap.name);
    const difference = substituteChange(item, swap);
    if (difference) difference.forEach((value, index) => { change[index] += value; });
    else unknownNutrition = true;
    const grams = parseShoppingAmount(item.amount).unit === 'szt.' ? ingredientGrams(item) : null;
    return { ...item, name: swap.name, amount: grams === null ? item.amount : formatShoppingQuantity(grams, 'g'), swappedFrom: item.name };
  });
  if (!swapped.length) return recipe;
  const result = { ...recipe, ingredients, swapped, unknownNutrition, approximate: change.some(Boolean) };
  result.calories = Math.max(0, Math.round((Number(recipe.calories) || 0) + change[0]));
  if (hasMacros(recipe)) {
    MACRO_FIELDS.forEach((field, index) => {
      result[field] = Math.max(0, Math.round(((Number(recipe[field]) || 0) + change[index + 1]) * 10) / 10);
    });
  }
  return result;
}

// Składnik w jednej linii: miara domowa z gramami, jeśli pasuje do ilości w przepisie, a inaczej same gramy.
function formatIngredientLine(item, factor, measures) {
  const measure = factor === 1 && !item.swappedFrom ? measures.get(shoppingKey(item.name)) : null;
  const sameAmount = measure && measure.replace(/\s/g, '').endsWith(`(${String(item.amount).replace(/\s/g, '')})`);
  return `${item.name}: ${sameAmount ? measure : scaleIngredientAmount(item.amount, factor)}`;
}

// Rozdziela opis i końcową listę „Miary domowe: • cebula – 1/4 sztuki (25 g)”. measures: Map(klucz składnika -> miara z gramami).
function splitHouseholdMeasures(description) {
  const text = String(description || '');
  const match = text.match(/\n?\s*Miary domowe:\s*\n((?:\s*•.*(?:\n|$))+)\s*$/);
  const measures = new Map();
  if (!match) return { description: text, measures };
  match[1].split('\n').forEach(line => {
    const parts = line.match(/^\s*•\s*(.+?)\s+–\s+(.+?)\s*$/);
    if (parts) measures.set(shoppingKey(parts[1]), parts[2]);
  });
  return { description: text.slice(0, match.index).trim(), measures };
}
