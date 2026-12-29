// Szacowanie kalorii jedzenia spoza planu. Działa bez internetu. Jedyny wyjątek to searchProducts: po kliknięciu wysyła samą nazwę produktu.
// Orientacyjne wartości gotowego dania: [kcal w 100 g, średnia porcja w g]. Napoje: 1 ml liczony jak 1 g.
const DISHES = {
  // Fast food i na mieście
  'pizza margherita': [250, 350], 'pizza z salami': [280, 380], 'pizza wegetariańska': [230, 380], kebab: [180, 350], 'kebab w tortilli': [175, 330], 'kebab w bułce': [185, 350], 'kebab na talerzu': [180, 500],
  hamburger: [250, 220], cheeseburger: [265, 230], 'hot dog': [270, 170], frytki: [300, 130], zapiekanka: [230, 250], 'nuggetsy z kurczaka': [290, 120], 'tortilla z kurczakiem': [210, 250], burrito: [190, 350],
  sushi: [150, 250], 'pad thai': [165, 350], 'kurczak curry z ryżem': [140, 400], 'ryż smażony z warzywami': [160, 300], ramen: [90, 550], falafel: [300, 120],
  // Zupy
  rosół: [45, 400], 'zupa pomidorowa': [55, 400], żurek: [75, 400], 'barszcz czerwony': [35, 350], 'barszcz z uszkami': [60, 400], 'zupa ogórkowa': [45, 400], 'zupa grochowa': [80, 400], 'zupa jarzynowa': [40, 400],
  krupnik: [50, 400], 'zupa pieczarkowa': [55, 400], 'zupa krem z dyni': [55, 350], 'zupa krem': [60, 350], kapuśniak: [45, 400], flaki: [75, 400], 'zupa gulaszowa': [80, 400],
  // Dania obiadowe
  'pierogi ruskie': [200, 250], 'pierogi z mięsem': [220, 250], 'pierogi z kapustą i grzybami': [175, 250], 'pierogi z owocami': [180, 250], 'kotlet schabowy': [290, 130], 'kotlet mielony': [240, 110], 'filet z kurczaka panierowany': [230, 130], 'filet z kurczaka grillowany': [150, 130],
  bigos: [110, 300], gołąbki: [120, 300], gulasz: [130, 250], 'spaghetti bolognese': [150, 350], 'spaghetti carbonara': [210, 330], lasagne: [160, 350], 'makaron z pesto': [220, 300], 'makaron z sosem pomidorowym': [130, 330],
  risotto: [150, 300], 'naleśniki z serem': [210, 250], 'naleśniki z dżemem': [230, 220], 'placki ziemniaczane': [220, 200], 'kopytka': [160, 250], 'kluski śląskie': [150, 250], 'pyzy z mięsem': [180, 280], 'leniwe pierogi': [200, 250],
  'żeberka pieczone': [290, 200], 'golonka': [270, 300], 'ryba smażona': [220, 150], 'ryba pieczona': [140, 150], 'fasolka po bretońsku': [120, 300], leczo: [80, 300], 'ziemniaki gotowane': [80, 200], 'ziemniaki puree': [105, 200], 'ryż gotowany': [130, 150], 'makaron gotowany': [150, 180], 'kasza gotowana': [115, 150],
  // Kanapki, śniadania, sałatki
  kanapka: [240, 120], 'kanapka z serem': [280, 100], 'kanapka z szynką': [230, 100], tost: [290, 120], 'jajecznica': [165, 150], 'jajko gotowane': [140, 55], omlet: [170, 150], owsianka: [105, 300], parówki: [260, 100], kiełbasa: [290, 120], 'kiełbasa z grilla': [310, 120],
  'sałatka jarzynowa': [160, 150], 'sałatka grecka': [110, 250], 'sałatka cezar': [160, 280], 'sałatka z kurczakiem': [120, 280], surówka: [70, 120], hummus: [250, 60],
  // Słodycze i przekąski
  sernik: [320, 120], szarlotka: [260, 130], 'ciasto czekoladowe': [390, 100], 'ciasto drożdżowe': [320, 90], makowiec: [370, 100], tort: [330, 120], brownie: [430, 80], pączek: [390, 70], drożdżówka: [330, 100], croissant: [410, 60], muffin: [380, 90],
  ciastka: [470, 40], piernik: [370, 60], gofr: [300, 120], 'gofr z bitą śmietaną': [290, 180], lody: [210, 120], sorbet: [120, 120], tiramisu: [290, 120], 'czekolada mleczna': [535, 30], 'czekolada gorzka': [560, 30], 'baton czekoladowy': [480, 50], cukierki: [420, 30], żelki: [340, 50],
  chipsy: [535, 50], popcorn: [440, 50], paluszki: [390, 40], orzechy: [620, 30], 'orzeszki solone': [610, 40],
  // Owoce
  banan: [95, 120], jabłko: [50, 170], pomarańcza: [47, 180], gruszka: [58, 170], winogrona: [70, 150], truskawki: [33, 200], borówki: [57, 120], arbuz: [31, 300],
  // Napoje
  'kawa czarna': [2, 200], 'kawa z mlekiem': [20, 220], cappuccino: [40, 200], latte: [47, 300], 'kawa mrożona z lodami': [90, 350], kakao: [80, 250], 'gorąca czekolada': [130, 200], cola: [42, 330], 'napój gazowany słodki': [42, 330], 'napój zero': [1, 330], 'sok pomarańczowy': [45, 250], 'sok jabłkowy': [46, 250], lemoniada: [40, 300], smoothie: [55, 300], 'napój energetyczny': [45, 250],
  piwo: [43, 500], 'piwo bezalkoholowe': [25, 500], 'wino wytrawne': [75, 150], 'wino słodkie': [100, 150], prosecco: [75, 150], wódka: [230, 40], drink: [110, 250], herbata: [1, 250], woda: [0, 250], mleko: [50, 200],
  // Części posiłku, np. „schabowy, ziemniaki, surówka”
  'mięso z kebaba': [235, 130], 'mięso mieszane': [235, 130], wołowina: [220, 130], wieprzowina: [240, 130], indyk: [140, 130], łosoś: [210, 130], szynka: [120, 30], boczek: [450, 30],
  tortilla: [295, 80], chleb: [250, 60], bułka: [270, 70], masło: [720, 10], 'ser żółty': [350, 30], twaróg: [130, 100], 'serek wiejski': [97, 200], jogurt: [65, 150], skyr: [65, 150], dżem: [240, 20], śmietana: [180, 30],
  warzywa: [30, 150], kapusta: [45, 120], szpinak: [25, 80], awokado: [160, 70], oliwa: [880, 10],
  'sos pieczeniowy': [80, 60], 'sos ostry': [90, 50], 'sos czosnkowy': [300, 40], 'sos pomidorowy': [50, 80], ketchup: [100, 20], majonez: [680, 15]
};
// Samo słowo, które pasowałoby do kilku dań.
const DISH_ALIASES = { kurczak: 'filet z kurczaka grillowany', ryż: 'ryż gotowany', makaron: 'makaron gotowany', kasza: 'kasza gotowana', ser: 'ser żółty', sos: 'sos pieczeniowy', ryba: 'ryba pieczona', burger: 'hamburger', koktajl: 'smoothie', 'krem z dyni': 'zupa krem z dyni' };
// Waga jednej sztuki, np. „8 pierogów”. Poza tą listą 2 lub 3 znaczy tyle porcji, a większa liczba nic nie zmienia.
const DISH_PIECES = {
  'pierogi ruskie': 35, 'pierogi z mięsem': 35, 'pierogi z kapustą i grzybami': 35, 'pierogi z owocami': 35, 'nuggetsy z kurczaka': 20, sushi: 30, gołąbki: 150, 'naleśniki z serem': 120, 'naleśniki z dżemem': 110, 'placki ziemniaczane': 60, parówki: 50, ciastka: 12, cukierki: 8, truskawki: 15,
  kanapka: 120, 'kanapka z serem': 100, 'kanapka z szynką': 100, tost: 120, 'jajko gotowane': 55, 'kotlet schabowy': 130, 'kotlet mielony': 110, hamburger: 220, cheeseburger: 230, 'hot dog': 170, pączek: 70, drożdżówka: 100, croissant: 60, muffin: 90, gofr: 120, 'baton czekoladowy': 50, banan: 120, jabłko: 170, pomarańcza: 180, gruszka: 170, chleb: 35, bułka: 70, tortilla: 80
};
const PIZZA_SLICE = 110;
// [danie, dodatki]: dodatek jest już w szacunku dania, więc nie dolicza się drugi raz, np. sos w kebabie albo makaron w rosole.
const DISH_SIDES = [
  [/^(kebab|hamburger|cheeseburger|hot dog|zapiekanka|burrito|tortilla z)/, /^(sos |surówka|warzywa|mięso|ketchup|majonez|tortilla$)/],
  [/^(zupa|rosół|barszcz|krupnik)/, /^(makaron|ryż) gotowany/]
];
const KEBAB_MEAT_SHARE = 0.37; // 150 g mięsa to ok. 410 g kebaba z plackiem, surówką i sosem
// Nieznane danie: [nazwa, kcal w 100 g, porcja w g]
const DISH_KINDS = { light: ['Lekkie', 80, 350], medium: ['Zwykłe', 150, 350], heavy: ['Ciężkie', 230, 350], sweet: ['Słodkie, przekąska', 400, 70] };
const DISH_SIZES = { small: 0.7, medium: 1, large: 1.4 };

const dishKey = text => String(text || '').toLocaleLowerCase('pl-PL').replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const DISH_ENDINGS = ['iami', 'ami', 'ach', 'iem', 'ego', 'emu', 'ymi', 'imi', 'owi', 'ych', 'ich', 'ow', 'em', 'ym', 'im', 'ej', 'om', 'ie', 'a', 'e', 'i', 'o', 'u', 'y'];
// „surówkami” i „surówka”, „frytek” i „frytki” to dla aplikacji to samo słowo.
const dishStem = word => {
  const ending = DISH_ENDINGS.find(end => word.endsWith(end) && word.length - end.length >= 3);
  return (ending ? word.slice(0, -ending.length) : word).replace(/(..)ek$/, '$1k');
};
const DISH_SMALL_WORDS = ['z', 'ze', 'w', 'na', 'do', 'po', 'i', 'oraz', 'plus'];
const dishWords = text => dishKey(text).split(' ').filter(Boolean);
const dishContent = text => dishWords(text).filter(word => !DISH_SMALL_WORDS.includes(word)).map(dishStem);
const DISH_KEYS = Object.keys(DISHES).map(name => ({ name, key: dishKey(name), words: dishContent(name), head: dishContent(name.split(/ (?:z|w|na|po) /)[0]) }));

// Danie z listy pasujące do wpisu albo null. „pizza” -> pierwsza pizza, „sernik babci” -> sernik.
function findDish(text) {
  const words = dishContent(text);
  if (!words.length || dishKey(text).length < 3) return null;
  const same = words.join(' ');
  const alias = Object.keys(DISH_ALIASES).find(name => dishContent(name).join(' ') === same);
  const longest = list => [...list].sort((a, b) => b.words.length - a.words.length || b.key.length - a.key.length)[0];
  const found = DISH_KEYS.find(dish => dish.words.join(' ') === same)
    || DISH_KEYS.find(dish => dish.name === DISH_ALIASES[alias])
    || longest(DISH_KEYS.filter(dish => dish.words.every(word => words.includes(word))))
    || DISH_KEYS.find(dish => dish.words.join(' ').startsWith(`${same} `))
    || DISH_KEYS.find(dish => words.every(word => dish.head.includes(word))); // „schabowy” tak, ale „szynka” to nie kanapka z szynką
  if (!found) return null;
  const [per100, portion] = DISHES[found.name];
  return { name: found.name, per100, portion, words: found.words };
}

// Rozmiar zapisany słowem, np. „duży kebab”.
const dishSize = text => dishWords(text).map(word => /^duz(y|a|e|ego|ej|ym|ych)$/.test(word) ? 'large' : /^mal(y|a|e|ego|ej|ym|ych)$/.test(word) ? 'small' : '').find(Boolean) || '';

const DISH_AMOUNT = /(\d+(?:[.,]\d+)?)\s*(kg|gram\p{L}*|g|ml|litr\p{L}*|l)(?!\p{L})/iu;
// Jedna część wpisu: { text, grams, count, size }
function readDishPart(raw) {
  const amount = DISH_AMOUNT.exec(raw);
  const rest = raw.replace(new RegExp(DISH_AMOUNT, 'giu'), ' ').replace(/\d+\s*cm(?!\p{L})/giu, ' ');
  const count = /^\s*(\d{1,2})\s*(?:x|×|szt\p{L}*\.?)?\s+(?=\p{L})/iu.exec(rest) || /(?<!\d)(\d{1,2})\s*szt/i.exec(rest);
  const isHalf = /(^|\s)(pół|połow\p{L}*)\s/iu.test(rest);
  const isSlice = /(^|\s)kawał\p{L}*\s/iu.test(rest);
  const size = dishSize(rest);
  return {
    text: rest.replace(/\d+/g, ' ').split(/\s+/).filter(word => word && !dishSize(word) && !/^(x|×|szt\.?|sztuk\p{L}*|pół|połow\p{L}*|kawał\p{L}*)$/iu.test(word)).join(' '),
    grams: amount ? Math.round(Number(amount[1].replace(',', '.')) * (/^(kg|l)/i.test(amount[2]) ? 1000 : 1)) : 0,
    count: count ? Number(count[1]) : 0,
    isHalf,
    isSlice,
    size
  };
}

// „schabowy z ziemniakami i surówką” -> trzy części. Nazwy, które lista zna w całości, zostają razem.
function splitDishText(text) {
  const covers = part => { const { text: name } = readDishPart(part); const dish = findDish(name); return Boolean(dish) && dishContent(name).every(word => dish.words.includes(word)); };
  const split = (part, separator) => covers(part) ? [part] : part.split(separator);
  return text.replace(/[()]/g, ' ').split(/[;+]|,(?!\d)/)
    .flatMap(part => split(part, /\s(?:i|oraz|plus)\s/i))
    .flatMap(part => {
      if (covers(part)) return [part];
      const [, left, right] = /^(.+?)\s(?:z|ze)\s(.+)$/i.exec(part) || [];
      if (!right) return [part];
      const main = readDishPart(left).text;
      const whole = findDish(readDishPart(part).text);
      const known = whole?.words.some(word => dishContent(main).includes(word)) ? whole.words : [];
      const side = findDish(readDishPart(right).text);
      // „kawa z mlekiem owsianym”: mleko już jest w kawie z mlekiem, więc nazwa zostaje w całości
      if (side ? side.words.every(word => known.includes(word)) : dishContent(right).some(word => known.includes(word))) return [part];
      return findDish(main) || side ? [left, right] : [part];
    })
    .map(part => part.trim()).filter(Boolean);
}

// Waga podana liczbą sztuk, połową albo kawałkiem; 0, gdy nic takiego nie wpisano.
function piecesWeight({ dish, count, isHalf, isSlice }) {
  if (isSlice && dish.name.startsWith('pizza')) return PIZZA_SLICE * (count || 1);
  const one = DISH_PIECES[dish.name];
  const weight = count && one ? one * count : count && count <= 3 ? dish.portion * count : 0;
  return isHalf ? Math.round((weight || dish.portion) / 2) : weight;
}

// Szacunek całego wpisu albo null: { name, per100, portion (g), size, parts: [{ name, grams, calories }], missing, included }.
function estimateDish(text) {
  const read = splitDishText(String(text || '')).map(readDishPart).filter(part => part.text);
  const found = read.map(part => ({ ...part, dish: findDish(part.text) }));
  const [host, sides] = DISH_SIDES.map(([dish, side]) => [found.find(part => part.dish && dish.test(part.dish.name)), side]).find(([part]) => part) || [];
  const isIncluded = part => Boolean(host) && part !== host && Boolean(part.dish) && sides.test(part.dish.name);
  const counted = found.filter(part => part.dish && !isIncluded(part));
  if (!counted.length) return null;
  const meat = host && /^kebab/.test(host.dish.name) ? found.find(part => isIncluded(part) && part.grams && part.dish.name.startsWith('mięso')) : null;
  const parts = counted.map(part => {
    const grams = part.grams || (part === host && meat ? Math.round(meat.grams / KEBAB_MEAT_SHARE / 10) * 10
      : piecesWeight(part) || (counted.length > 1 ? dishGrams(part.dish, part.size) : part.dish.portion));
    return { name: part.dish.name, grams, calories: part.dish.per100 * grams / 100 };
  });
  const portion = parts.reduce((sum, part) => sum + part.grams, 0);
  const isGiven = counted.length === 1 && Boolean(counted[0].grams || (counted[0] === host && meat) || piecesWeight(counted[0]));
  return {
    name: parts.map(part => part.name).join(', '),
    per100: parts.reduce((sum, part) => sum + part.calories, 0) / portion * 100,
    portion,
    size: counted.length === 1 && !isGiven ? counted[0].size : '', // przy kilku częściach rozmiar jest już policzony w każdej
    parts,
    missing: found.filter(part => !part.dish).map(part => part.text),
    included: [...new Set(found.filter(isIncluded).map(part => part.dish.name))]
  };
}

// ---------- Własne dania z wcześniejszych wpisów ----------

const splitExtraName = text => { const [, name, grams] = /^(.*?)(?:, (\d+) g)?$/s.exec(text); return { name, grams: Number(grams) || 0 }; };
const ownDishKey = text => dishWords(text).map(dishStem).join(' ');
const OLD_KEBAB = 215; // dawna wartość z listy; wpis policzony z niej to szacunek aplikacji, a nie własna liczba

// Najnowsze kalorie wpisane ręcznie, znalezione w internecie albo wybrane dla nieznanego dania. extras: wpisy od najstarszego.
function collectOwnDishes(extras) {
  const own = new Map();
  extras.forEach(extra => {
    if (typeof extra?.name !== 'string' || !Number.isFinite(extra.calories)) return;
    const { name, grams } = splitExtraName(extra.name);
    const dish = estimateDish(name);
    const isEstimate = dish && grams && [dish.per100, ...(/^kebab/.test(dish.name) ? [OLD_KEBAB] : [])].some(per100 => dishCalories({ per100 }, grams) === extra.calories);
    const key = ownDishKey(name);
    if (!key || isEstimate) return;
    own.delete(key);
    own.set(key, { name, grams, calories: extra.calories });
  });
  return own;
}

// ---------- Szukanie produktu w Open Food Facts ----------

const PRODUCT_SEARCH_URL = 'https://search.openfoodfacts.org/search';

// Wysyła tylko nazwę, bez wagi. Wynik: [{ name, per100 }] albo wyjątek, gdy baza nie odpowiada.
async function searchProducts(text) {
  const query = String(text).replace(new RegExp(DISH_AMOUNT, 'giu'), ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const url = `${PRODUCT_SEARCH_URL}?${new URLSearchParams({ q: query, langs: 'pl', page_size: '20', fields: 'product_name,product_name_pl,brands,nutriments' })}`;
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Baza produktów: ${response.status}`);
  const { hits } = await response.json();
  const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const products = (Array.isArray(hits) ? hits : []).map(hit => {
    const name = clean(hit?.product_name_pl) || clean(hit?.product_name);
    const brand = clean([hit?.brands].flat()[0]).split(',')[0].replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('pl-PL'));
    const per100 = Math.round(hit?.nutriments?.['energy-kcal_100g']);
    return { name: (brand && !dishKey(name).includes(dishKey(brand)) ? `${name} ${brand}` : name).slice(0, 80), per100, isNamed: Boolean(name) };
  }).filter(({ per100, isNamed }) => isNamed && per100 >= 0 && per100 <= 900);
  return products.filter((item, i) => products.findIndex(other => dishKey(other.name) === dishKey(item.name)) === i).slice(0, 6).map(({ name, per100 }) => ({ name, per100 }));
}

const dishGrams = (dish, size) => Math.round(dish.portion * (DISH_SIZES[size] || 1) / 10) * 10;
// Zaokrąglenie do 10 kcal: dokładniejsza liczba udawałaby pewność, której tu nie ma.
const dishCalories = (dish, grams) => { const value = dish.per100 * grams / 100; return value < 20 ? Math.round(value) : Math.round(value / 10) * 10; };
