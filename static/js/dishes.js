// Szacowanie kalorii jedzenia spoza planu. Działa bez internetu, niczego nie wysyła.
// Orientacyjne wartości gotowego dania: [kcal w 100 g, średnia porcja w g]. Napoje: 1 ml liczony jak 1 g.
const DISHES = {
  // Fast food i na mieście
  'pizza margherita': [250, 350], 'pizza z salami': [280, 380], 'pizza wegetariańska': [230, 380], kebab: [215, 400], 'kebab w bułce': [215, 350], 'kebab na talerzu': [180, 500],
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
  piwo: [43, 500], 'piwo bezalkoholowe': [25, 500], 'wino wytrawne': [75, 150], 'wino słodkie': [100, 150], prosecco: [75, 150], wódka: [230, 40], drink: [110, 250]
};
const DISH_SIZES = { small: 0.7, medium: 1, large: 1.4 };

const dishKey = text => String(text || '').toLocaleLowerCase('pl-PL').replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const DISH_KEYS = Object.keys(DISHES).map(name => ({ name, key: dishKey(name) }));

// Danie z listy pasujące do wpisu albo null. „pizza” -> pierwsza pizza, „sernik babci” -> sernik.
function findDish(text) {
  const key = dishKey(text);
  if (key.length < 3) return null;
  const words = key.split(' ');
  const longest = list => [...list].sort((a, b) => b.key.length - a.key.length)[0];
  const found = DISH_KEYS.find(dish => dish.key === key)
    || longest(DISH_KEYS.filter(dish => dish.key.split(' ').every(word => words.includes(word))))
    || DISH_KEYS.find(dish => dish.key.startsWith(`${key} `))
    || DISH_KEYS.find(dish => words.every(word => dish.key.split(' ').includes(word)));
  if (!found) return null;
  const [per100, portion] = DISHES[found.name];
  return { name: found.name, per100, portion };
}

const dishGrams = (dish, size) => Math.round(dish.portion * (DISH_SIZES[size] || 1) / 10) * 10;
// Zaokrąglenie do 10 kcal: dokładniejsza liczba udawałaby pewność, której tu nie ma.
const dishCalories = (dish, grams) => { const value = dish.per100 * grams / 100; return value < 20 ? Math.round(value) : Math.round(value / 10) * 10; };
