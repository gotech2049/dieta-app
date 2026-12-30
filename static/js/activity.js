// Ruch: daty, czas treningu i kopia ze Stravy. Wspólne dla strony głównej, Treningów, Pomiarów i „Dla dietetyka”.
// Zasady Stravy (kopia najwyżej 7 dni, tylko dla właścicielki konta) są opisane w strava.js.

// Data lokalna. toISOString() liczy w UTC, więc po północy dawałoby poprzedni dzień.
const dayKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const parseDay = key => new Date(key + 'T00:00:00');
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDay(value).getTime());

// Starsze wpisy nie mają osobnego pola z czasem, więc czytamy go z opisu: „Bieganie 30 min”, „1 godz. 15 min”, „1,5 h” albo sama liczba. 0 = nie podano.
function minutesFromText(text) {
  const number = match => match ? Number(match[1].replace(',', '.')) : 0;
  const minutes = number(/(\d+(?:[.,]\d+)?)\s*min/i.exec(text)) + 60 * number(/(\d+(?:[.,]\d+)?)\s*(?:godz|h(?![a-ząćęłńóśźż]))/i.exec(text));
  return Math.min(1440, Math.round(minutes || number(/^\s*(\d+)\s*$/.exec(text))));
}

const formatMinutes = minutes => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} godz.${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
const trainingMinutes = item => item.minutes || minutesFromText(item.description);

const STRAVA_KEY = 'dieta_strava_v1'; // { fetchedAt, activities }
const STRAVA_MAX_AGE = 7 * 86400000;

const STRAVA_KINDS = {
  strength: ['WeightTraining'],
  interval: ['HighIntensityIntervalTraining', 'Crossfit'],
  flexibility: ['Yoga', 'Pilates'],
  sport: ['Dance', 'Soccer', 'Tennis', 'Padel', 'Pickleball', 'Racquetball', 'Squash', 'Badminton', 'TableTennis', 'Basketball', 'Volleyball', 'Cricket', 'Golf', 'RockClimbing'],
  other: ['Walk', 'Workout', '']
};

// Nazwa jest dokładniejsza niż typ ze Stravy: „Zajęcia: zumba” bywa w Stravie zwykłym „Workout”.
function stravaKind(type, name) {
  const text = name.toLowerCase();
  if (/interwa|interval|hiit|tabata/.test(text)) return 'interval';
  if (/zajęcia|zumba|aerobik|aerobic|fitness/.test(text)) return 'sport';
  if (/siłow|siłown|strength/.test(text)) return 'strength';
  if (/spacer/.test(text)) return 'other';
  return Object.keys(STRAVA_KINDS).find(kind => STRAVA_KINDS[kind].includes(type)) || 'cardio';
}

// Dane z sieci: tylko znane pola i typy. Zwraca null, gdy plik jest zły albo za stary.
function cleanStrava(data, now = Date.now()) {
  const fetched = Date.parse(data?.fetchedAt);
  if (!Number.isFinite(fetched) || now - fetched > STRAVA_MAX_AGE || !Array.isArray(data.activities)) return null;
  const number = value => Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const activities = data.activities.flatMap(item => {
    const start = Date.parse(item?.start);
    const local = typeof item?.local === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(item.local) ? item.local : '';
    if (!Number.isSafeInteger(item?.id) || !Number.isFinite(start) || !isDay(local.slice(0, 10))) return [];
    const text = value => typeof value === 'string' ? value.slice(0, 200) : '';
    return [{ id: item.id, name: text(item.name), type: text(item.type), start: item.start, local, elapsed: number(item.elapsed), moving: number(item.moving), distance: number(item.distance), calories: number(item.calories) }];
  });
  return { fetchedAt: data.fetchedAt, activities };
}

// Ten sam trening z dwóch aplikacji: zapisy nakładają się w czasie przynajmniej w połowie krótszego z nich.
// Zostaje zapis z kaloriami, a przy równych szansach dłuższy. Brakujący dystans uzupełnia drugi zapis.
function mergeStravaDuplicates(activities) {
  const span = item => [Date.parse(item.start), Date.parse(item.start) + (item.elapsed || item.moving) * 1000];
  const isSame = (a, b) => {
    const [startA, endA] = span(a);
    const [startB, endB] = span(b);
    const shorter = Math.min(endA - startA, endB - startB);
    return shorter > 0 && Math.min(endA, endB) - Math.max(startA, startB) >= shorter / 2;
  };
  const groups = [];
  const unique = [...new Map(activities.map(item => [item.id, item])).values()];
  const better = (a, b) => Boolean(b.calories) - Boolean(a.calories) || (b.moving || b.elapsed) - (a.moving || a.elapsed);
  // Od najlepszego zapisu, więc krótkie kawałki dołączają do niego, a nie sklejają dwóch różnych treningów.
  unique.sort(better).forEach(item => {
    const group = groups.find(([best]) => isSame(best, item));
    if (group) group.push(item);
    else groups.push([item]);
  });
  return groups.map(([best, ...rest]) => ({
    ...best,
    date: best.local.slice(0, 10),
    kind: stravaKind(best.type, best.name),
    seconds: best.moving || best.elapsed,
    distance: best.distance || rest.find(item => item.distance)?.distance || 0,
    copies: rest.length + 1
  })).sort((a, b) => b.start.localeCompare(a.start));
}

const sumOf = (list, field) => list.reduce((total, item) => total + item[field], 0);

function readStrava() {
  try {
    const data = cleanStrava(JSON.parse(localStorage.getItem(STRAVA_KEY) || 'null'));
    if (!data) localStorage.removeItem(STRAVA_KEY); // także kopia starsza niż 7 dni
    return data;
  } catch {
    localStorage.removeItem(STRAVA_KEY);
    return null;
  }
}

// Pobiera świeżą kopię z GitHuba. Bez internetu zgłasza błąd i zostaje ostatnia.
async function fetchStrava(config) {
  const response = await githubRequest(config, '/contents/strava.json?ref=strava', { accept: 'application/vnd.github.raw+json' });
  if (response.status === 404) localStorage.removeItem(STRAVA_KEY); // automat nieustawiony albo wyłączony
  else if (response.ok) {
    const data = cleanStrava(await response.json());
    if (data) localStorage.setItem(STRAVA_KEY, JSON.stringify(data));
  }
}

const TRAINING_EVERY = 2; // trening co drugi dzień
const ACTIVE_DAY_MINUTES = 30; // tyle ruchu, także spaceru, wystarcza na dziś
const WEEK_MINUTES = 150; // zalecane minimum umiarkowanego ruchu w tygodniu (WHO, NIDDK)

// Spacer i rozciąganie to nie trening. „Inne” bez takiej nazwy się liczy, bo zwykły „Workout” ze Stravy też jest „Inne”.
const isWorkout = ({ kind, type, text }) => ['strength', 'cardio', 'interval', 'sport'].includes(kind)
  || (kind === 'other' && type !== 'Walk' && !/spacer|jog[aię]|rozciąg|stretch/i.test(text));

// Ile dni temu był ostatni trening, 0 = dzisiaj, Infinity = żadnego nie widać. null = nie ma skąd wiedzieć.
function daysSinceWorkout({ trainings, copy, today = dayKey(new Date()) }) {
  if (!copy && !trainings.length) return null;
  const manual = trainings.filter(item => isDay(item?.date))
    .map(item => ({ date: item.date, type: item.type === 'walk' ? 'Walk' : '', kind: ['strength', 'cardio', 'interval', 'sport', 'flexibility'].includes(item.type) ? item.type : 'other', text: String(item.description || '') }));
  const synced = copy ? mergeStravaDuplicates(copy.activities).map(item => ({ ...item, text: item.name })) : [];
  const last = [...manual, ...synced].filter(item => item.date <= today && isWorkout(item)).map(item => item.date).sort().pop();
  return last ? Math.round((parseDay(today) - parseDay(last)) / 86400000) : Infinity;
}

// Czy dzisiaj jest już dość ruchu, np. spacer. Ręczny wpis bez podanego czasu też wystarcza.
function wasActiveToday({ trainings, copy, today = dayKey(new Date()) }) {
  const manual = trainings.filter(item => item?.date === today).map(item => trainingMinutes(item) || ACTIVE_DAY_MINUTES);
  const synced = copy ? mergeStravaDuplicates(copy.activities).filter(item => item.date === today).map(item => item.seconds / 60) : [];
  return Math.round([...manual, ...synced].reduce((sum, minutes) => sum + minutes, 0)) >= ACTIVE_DAY_MINUTES;
}

// Krótki tekst, gdy wypada dzień treningu. Pusty = trening był dziś albo wczoraj, dziś był inny ruch albo nie ma skąd wiedzieć.
function workoutDue(data) {
  const days = daysSinceWorkout(data);
  if (days === null || days < TRAINING_EVERY || wasActiveToday(data)) return '';
  return `Dziś pora na trening.${days === Infinity ? '' : ` Ostatni był ${days} dni temu.`}`;
}

// Przypomnienie w „Treningach”. copy: kopia ze Stravy albo null. Godzina pobrania jest niżej, przy treningach.
function activityAlert(data) {
  const due = workoutDue(data);
  return due && `${due} Plan to trening co drugi dzień, a między treningami odpoczynek albo spacer.`;
}
