// „Na co uważać” z „Moich danych”: znane problemy zdrowotne i czerwone ostrzeżenia w modułach.
// Zapis zostaje tylko w tej przeglądarce: klucz „dieta_…” nie trafia do kopii, na GitHub, do raportu ani do e-maila.
// Ostrzeżenie nigdy nie wymienia problemu zdrowotnego, bo widać je na ekranie. Progi są ogólne i nie zastępują lekarza.

const HEALTH_KEY = 'dieta_health_v1'; // { watch: ['heart', …], name: 'nazwa przy „Inne”', look: ['weight', …] }
const HEALTH_PROBLEMS = {
  heart: 'Nadciśnienie lub serce',
  diabetes: 'Cukrzyca lub insulinooporność',
  thyroid: 'Tarczyca',
  joints: 'Stawy lub kręgosłup',
  kidney: 'Nerki',
  other: 'Inne'
};
const HEALTH_LOOK = { weight: 'Waga', training: 'Treningi', food: 'Jedzenie' }; // co obserwować przy „Inne”
const HEALTH_NAME_LENGTH = 80;

const FAST_WEEKLY = 0.01; // zmiana wagi na tydzień
const SUDDEN_KG = 2; // przyrost w kilka dni, od którego radzi się zgłosić do lekarza (Heart Failure Matters)
const MAX_PROTEIN = 1.3; // g na kg wagi dziennie (KDIGO 2024)
const LONG_TRAINING = 60; // minuty; ten próg i następny to założenia aplikacji
const TRAINING_STREAK = 4; // dni z rzędu
const THYROID_CHANGE = 0.02;
const THYROID_DAYS = 10; // tyle pełnych dni trzeba, żeby bilans coś mówił

function cleanHealth(data) {
  const known = (list, names) => Object.keys(names).filter(key => Array.isArray(list) && list.includes(key));
  const watch = known(data?.watch, HEALTH_PROBLEMS);
  if (!watch.length) return null;
  if (!watch.includes('other')) return { watch };
  return { watch, name: String(data.name || '').trim().slice(0, HEALTH_NAME_LENGTH), look: known(data.look, HEALTH_LOOK) };
}

const readHealth = () => cleanHealth(reminderData(HEALTH_KEY));

function saveHealth(data) {
  const clean = cleanHealth(data);
  if (clean) localStorage.setItem(HEALTH_KEY, JSON.stringify(clean));
  else localStorage.removeItem(HEALTH_KEY);
}

const isWatched = (health, problem) => Boolean(health?.watch.includes(problem));
const isLookedAt = (health, area) => isWatched(health, 'other') && health.look.includes(area);
const daysAgo = (now, count) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - count));
const daysApart = (from, to) => Math.round((parseDay(to) - parseDay(from)) / 86400000);
const oneDecimal = value => value.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const healthList = key => { const list = reminderData(key); return Array.isArray(list) ? list : []; };

// Pełne lata w podanym dniu, np. „41 lat”.
const ageOn = (birthDate, day) => Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (day.slice(5) < birthDate.slice(5) ? 1 : 0);
const DAILY_ACTIVITY = 1.2; // zwykły dzień bez treningu: spoczynkowe zużycie energii + 20%
// Wzór Mifflina-St Jeora. Bez podanej płci bierze środek między wzorami (do 85 kcal różnicy). null, gdy brakuje danych.
const SEX_PART = { female: -161, male: 5 };
function restingCalories(profile, weight, day) {
  if (!profile?.birthDate || !profile.height || !weight) return null;
  return 10 * weight + 6.25 * profile.height - 5 * ageOn(profile.birthDate, day) + (SEX_PART[profile.sex] ?? -78);
}

// ---------- Dane ----------

// Wagi od startu pomiarów, od najstarszej.
function healthWeights() {
  const start = reminderData('measurements_profile_v1')?.startDate || '';
  return healthList('measurements_weight_v1')
    .filter(item => isReminderDate(item?.date) && item.value > 0 && item.date >= start)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Wpisy ręczne i kopia ze Stravy w jednej postaci: { date, kind, minutes, hard, run }.
function healthTrainings() {
  const manual = healthList('measurements_training_v1').filter(item => isReminderDate(item?.date))
    .map(item => ({ date: item.date, kind: item.type === 'walk' ? 'other' : item.type, minutes: trainingMinutes({ ...item, description: String(item.description || '') }), intensity: item.intensity, text: String(item.description || '') }));
  const copy = readStrava();
  const synced = copy ? mergeStravaDuplicates(copy.activities).map(item => ({ date: item.date, kind: item.kind, minutes: Math.round(item.seconds / 60), text: item.name, isRun: /^(Run|TrailRun|VirtualRun)$/.test(item.type) })) : [];
  return [...manual, ...synced].map(({ date, kind, minutes, intensity, text, isRun }) => ({
    date, kind, minutes,
    hard: kind === 'interval' || intensity === 'high',
    run: kind !== 'other' && Boolean(isRun || /bieg/i.test(text))
  }));
}

function plannerWeeks() {
  const weeks = [...healthList('planner_premium_weekly_archive_v1'), reminderData('planner_premium_weekly_draft_v1')]; // szkic jest nowszy niż historia
  return new Map(weeks.filter(week => isReminderDate(week?.startDate)).map(week => [week.startDate, week]));
}

const mondayKey = date => {
  const day = parseDay(date);
  return dayKey(new Date(day.getFullYear(), day.getMonth(), day.getDate() - (day.getDay() + 6) % 7));
};

// Posiłki jednego dnia: { skipped, full, eaten (kcal), protein (g w planie) }. protein: null, gdy plan jest krótki albo brakuje w nim makro.
function healthFood(weeks, date) {
  const week = weeks.get(mondayKey(date));
  const day = DAYS[(parseDay(date).getDay() + 6) % 7];
  const extras = week?.extras?.[day];
  const planned = Object.entries(week?.meals?.[day] || {}).filter(([, recipe]) => recipe)
    .map(([meal, recipe]) => [meal, applySwaps(recipe, week.swaps?.[day]?.[meal])]);
  const own = planned.filter(([meal]) => !isMealReplaced(extras, meal));
  const eatenOwn = own.filter(([meal]) => week.eaten?.[day]?.[meal]);
  const skipped = own.filter(([meal]) => week.skipped?.[day]?.[meal] && !week.eaten?.[day]?.[meal]).length;
  const added = sumExtras(extras);
  const sum = summarizeDay(Object.fromEntries(planned), week?.eaten?.[day], week?.portions?.[day], extras);
  const known = eatenOwn.every(([, recipe]) => Number(recipe.calories) > 0) && !added.unknown;
  return {
    skipped,
    eaten: sum.eaten.calories,
    full: own.length + added.count >= 3 && eatenOwn.length + skipped === own.length && added.eaten === added.count && known && sum.eaten.calories > 0,
    protein: planned.length >= 3 && planned.every(([, recipe]) => hasMacros(recipe)) ? sum.planned.protein : null
  };
}

// ---------- Ostrzeżenia ----------

const inDays = count => count === 1 ? '1 dnia' : `${count} dni`;
const warning = text => `OSTRZEŻENIE: ${text}`;

// Ostatni pomiar i wcześniejszy o 2–6 tygodni. null, gdy ich nie ma albo ostatni jest stary.
function weightSpan(weights, now) {
  const last = weights[weights.length - 1];
  if (!last || reminderAge(last.date, now) > 14) return null; // stary pomiar nie mówi, co dzieje się teraz
  const earlier = weights.filter(item => daysApart(item.date, last.date) >= 14 && daysApart(item.date, last.date) <= 42).pop();
  return earlier ? { last, earlier, days: daysApart(earlier.date, last.date), change: last.value - earlier.value } : null;
}

// Przy miesiączce organizm zatrzymuje wodę, więc sam wzrost nie jest wtedy powodem do ostrzeżenia.
const isPeriodWeek = date => healthList('measurements_notes_v1')
  .some(note => Array.isArray(note?.tags) && note.tags.includes('period') && isReminderDate(note.date) && mondayKey(note.date) === mondayKey(date));

// Nagła zmiana w ciągu 7 dni, w kg ze znakiem, albo null.
function suddenChange(weights, now) {
  const last = weights[weights.length - 1];
  if (!last || reminderAge(last.date, now) > 7) return null;
  return weights.filter(item => item.date < last.date && daysApart(item.date, last.date) <= 7)
    .map(item => ({ kg: Math.round((last.value - item.value) * 10) / 10, days: daysApart(item.date, last.date) }))
    .filter(({ kg }) => Math.abs(kg) > SUDDEN_KG)
    .sort((a, b) => Math.abs(b.kg) - Math.abs(a.kg))[0] || null;
}

// Waga idzie w drugą stronę, niż wynika z odhaczonych posiłków. Kopia ze Stravy sięga tylko 7 dni, więc treningów nie doliczamy.
// Przy wzroście wagi to nie szkodzi (z nimi niedobór byłby większy), a przy spadku duży zapas pokrywa nawet częste treningi.
function isWeightAgainstFood({ last, earlier, days, change }) {
  if (Math.abs(change) / earlier.value < THYROID_CHANGE) return false;
  const profile = reminderData('measurements_profile_v1');
  const weeks = plannerWeeks();
  const lastDay = parseDay(last.date);
  const full = Array.from({ length: days }, (_, i) => daysAgo(lastDay, i + 1)).map(date => healthFood(weeks, date)).filter(food => food.full);
  const resting = restingCalories(profile, last.value, last.date);
  if (resting === null || full.length < THYROID_DAYS) return false;
  const ratio = full.reduce((sum, food) => sum + food.eaten, 0) / full.length / (resting * DAILY_ACTIVITY);
  return change > 0 ? ratio < 0.9 && !isPeriodWeek(last.date) : ratio > 1.4;
}

// Tempo powyżej 1% na tydzień ostrzega każdego, reszta zależy od zaznaczonych problemów.
function weightWarnings(now = new Date(), health = readHealth()) {
  const weights = healthWeights();
  const list = [];
  const sudden = suddenChange(weights, now);
  if (sudden && sudden.kg > 0 && isWatched(health, 'heart')) {
    list.push(warning(`waga wzrosła o ${oneDecimal(sudden.kg)} kg w ciągu ${inDays(sudden.days)}. Tak nagły wzrost może oznaczać zatrzymanie wody. Skontaktuj się z lekarzem, a przy duszności lub obrzękach od razu.`));
  } else if (sudden && isLookedAt(health, 'weight')) {
    list.push(warning(`waga ${sudden.kg > 0 ? 'wzrosła' : 'spadła'} o ${oneDecimal(Math.abs(sudden.kg))} kg w ciągu ${inDays(sudden.days)}. Zmierz się jeszcze raz, a jeśli wynik się powtórzy, powiedz o tym lekarzowi.`));
  }
  const span = weightSpan(weights, now);
  if (!span) return list;
  const weekly = span.change / span.days * 7;
  // Zapas na błąd ułamków, żeby równo 1% nie ostrzegało.
  if (!list.length && Math.abs(weekly) / span.earlier.value > FAST_WEEKLY + 1e-6 && !(weekly > 0 && isPeriodWeek(span.last.date))) {
    list.push(warning(`waga ${weekly < 0 ? 'spada' : 'rośnie'} za szybko, średnio ${oneDecimal(Math.abs(weekly))} kg na tydzień. Powiedz o tym dietetykowi lub lekarzowi.`));
  }
  if (isWatched(health, 'thyroid') && isWeightAgainstFood(span)) {
    list.push(warning(`waga ${span.change > 0 ? 'rośnie, choć z odhaczonych posiłków wynika niedobór kalorii' : 'spada, choć z odhaczonych posiłków wynika nadwyżka kalorii'}. Powiedz o tym lekarzowi.`));
  }
  return list;
}

// Dotyczy treningów z dzisiaj i wczoraj.
function trainingWarnings(now = new Date(), health = readHealth()) {
  if (!health) return [];
  const list = [];
  const trainings = healthTrainings();
  const recent = [['dziś', daysAgo(now, 0)], ['wczoraj', daysAgo(now, 1)]]
    .map(([word, date]) => ({ word, date, items: trainings.filter(item => item.date === date) }));
  const find = test => recent.map(day => ({ ...day, item: day.items.find(test) })).find(day => day.item);
  const isExercise = item => !['other', 'flexibility'].includes(item.kind);

  const hard = find(item => item.hard);
  const long = find(item => isExercise(item) && item.minutes >= LONG_TRAINING);
  if (hard && isWatched(health, 'heart')) {
    list.push(warning(`${hard.word} był intensywny trening. Przy bólu w klatce piersiowej, duszności lub zawrotach głowy przerwij wysiłek i wezwij pomoc (112). Rodzaj ćwiczeń ustal z lekarzem.`));
  }
  if (isWatched(health, 'diabetes')) {
    const weeks = plannerWeeks();
    const hungry = recent.find(day => day.items.some(item => isExercise(item) || item.minutes >= DAILY_MINUTES) && healthFood(weeks, day.date).skipped);
    if (hungry) list.push(warning(`${hungry.word} był ruch, a posiłek jest oznaczony ✕. Uważaj na drżenie, poty i osłabienie, także kilka godzin po wysiłku. Postępuj wtedy tak, jak zalecił lekarz.`));
  }
  if (isWatched(health, 'joints')) {
    const run = find(item => item.run);
    const active = back => trainings.some(item => item.date === daysAgo(now, back) && isExercise(item));
    const from = active(0) ? 0 : 1; // dzisiaj można jeszcze odpocząć
    let streak = 0;
    while (active(from + streak)) streak += 1;
    const reasons = [
      run && `${run.word} było bieganie`,
      long && `${long.word} trening trwał ${long.item.minutes} min`,
      streak >= TRAINING_STREAK && `treningi są już ${streak} dni z rzędu`
    ].filter(Boolean);
    if (reasons.length) list.push(warning(`${reasons.join(', ')}. Jeśli ból trwa ponad godzinę po treningu, było za dużo. Łagodniejsze są rower i pływanie.`));
  }
  const demanding = hard || long;
  if (demanding && isLookedAt(health, 'training')) {
    list.push(warning(`${demanding.word} był ${hard ? 'intensywny' : 'długi'} trening. Obserwuj samopoczucie, a przy dolegliwościach zrób przerwę.`));
  }
  return list;
}

function foodWarnings(now = new Date(), health = readHealth()) {
  if (!health) return [];
  const list = [];
  const weeks = plannerWeeks();
  const today = daysAgo(now, 0);
  if (isWatched(health, 'kidney')) {
    const monday = parseDay(mondayKey(today));
    const protein = Array.from({ length: 7 }, (_, i) => healthFood(weeks, daysAgo(monday, -i)).protein).filter(value => value !== null);
    const weight = healthWeights().pop()?.value;
    const average = protein.reduce((sum, value) => sum + value, 0) / protein.length;
    if (weight && protein.length >= 3 && average / weight > MAX_PROTEIN) {
      list.push(warning(`w planie na ten tydzień jest dużo białka: średnio ${Math.round(average)} g dziennie, czyli ${oneDecimal(average / weight)} g na kg wagi. Omów to z lekarzem lub dietetykiem.`));
    }
  }
  if (isLookedAt(health, 'food')) {
    const day = [['dziś', today], ['wczoraj', daysAgo(now, 1)]].map(([word, date]) => ({ word, skipped: healthFood(weeks, date).skipped })).find(({ skipped }) => skipped >= 2);
    if (day) list.push(warning(`${day.word} są ${day.skipped} posiłki oznaczone ✕. Obserwuj samopoczucie i spróbuj wrócić do regularnego jedzenia.`));
  }
  return list;
}

// Paski w modułach i kafelki strony głównej, każde ostrzeżenie w osobnej linii.
Object.entries({ weight: weightWarnings, training: trainingWarnings, food: foodWarnings }).forEach(([area, warnings]) => {
  REMINDERS[`${area}-warning`] = REMINDERS[`${area}-warning-tile`] = () => warnings().join('\n');
});
