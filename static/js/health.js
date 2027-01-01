// „Na co uważać” z Ustawień: znane problemy zdrowotne, leki i czerwone ostrzeżenia w modułach.
// Zapis zostaje tylko w tej przeglądarce: klucz „dieta_…” nie trafia do kopii, na GitHub ani do tabeli raportu.
// Do e-maila dla dietetyka wchodzi tylko po kliknięciu właścicielki (healthMessage w dietitian.js).
// Ostrzeżenie nigdy nie wymienia problemu ani leku, bo widać je na ekranie. Progi są ogólne i nie zastępują lekarza.

const HEALTH_KEY = 'dieta_health_v1'; // { watch: ['heart', …], meds: { sleeping: { name } }, name: 'nazwa przy „Inne”', look: ['weight', …] }
const HEALTH_PROBLEMS = {
  heart: 'Nadciśnienie lub serce',
  diabetes: 'Cukrzyca lub insulinooporność',
  thyroid: 'Tarczyca',
  joints: 'Stawy lub kręgosłup',
  kidney: 'Nerki',
  gallstones: 'Kamica żółciowa',
  lymph: 'Zastoje limfy',
  antidepressants: 'Antydepresanty',
  sleeping: 'Leki na sen',
  other: 'Inne'
};
const HEALTH_LOOK = { weight: 'Waga', training: 'Treningi', food: 'Jedzenie' }; // co obserwować przy „Inne”
const HEALTH_NAME_LENGTH = 80;

// Na co wpływa zaznaczony problem i kiedy aplikacja ostrzega. Stały, ogólny opis: aplikacja niczego nie szuka w internecie,
// bo zaznaczony problem trafiłby wtedy do obcej strony. text: co warto wiedzieć, warn: kiedy pojawi się ostrzeżenie (pusto = aplikacja tego nie sprawdza),
// title: nazwa wiersza inna niż zwykle, urgent: kiedy szukać pilnej pomocy.
const HEALTH_INFO = {
  heart: {
    weight: { text: 'Dodatkowe kilogramy obciążają serce i podnoszą ciśnienie. Nagły przyrost może oznaczać zatrzymanie wody.', warn: 'nagły przyrost wagi' },
    training: { text: 'Umiarkowany ruch pomaga obniżyć ciśnienie. Bardzo intensywny wysiłek ustal najpierw z lekarzem.', warn: 'intensywny trening' },
    food: { text: 'Mniej soli pomaga obniżyć ciśnienie.' },
    source: 'NHS, British Heart Foundation, Heart Failure Matters'
  },
  diabetes: {
    weight: { text: 'Przy nadwadze już utrata około 5% wagi poprawia poziom cukru.' },
    training: { text: 'Ruch pomaga utrzymać cukier w normie. Przy insulinie i niektórych tabletkach może go jednak obniżyć za bardzo.', warn: 'ruch w dniu z pominiętym posiłkiem' },
    food: { text: 'Trzymaj się ilości węglowodanów z planu i nie pomijaj posiłków. Bardzo restrykcyjną dietę uzgodnij z lekarzem. Alkohol może obniżyć cukier.', warn: 'węglowodany wyraźnie inne niż w planie' },
    source: 'NHS, NICE'
  },
  thyroid: {
    weight: { text: 'Przy niedoborze hormonów waga może rosnąć, a przy nadmiarze spadać, niezależnie od jedzenia.', warn: 'zmiana wagi wbrew kaloriom albo celowi' },
    training: { text: 'Duże zmęczenie może być znakiem, że trzeba sprawdzić hormony, a nie że trening był za krótki.' },
    food: { text: 'Lewotyroksynę bierze się na czczo, 30–60 minut przed śniadaniem i kawą. Między nią a wapniem lub żelazem zachowaj około 4 godzin. Soję jedz w stałej ilości.' },
    source: 'Patient.info'
  },
  joints: {
    weight: { text: 'Niższa waga zmniejsza obciążenie kolan i ból.' },
    training: { text: 'Spacer, rower i pływanie obciążają stawy mniej niż bieganie. Pomagają też ćwiczenia wzmacniające.', warn: 'bieganie, długi trening albo wiele dni z rzędu' },
    source: 'badanie IDEA (dieta i ruch przy chorobie kolan) i przeglądy badań'
  },
  gallstones: {
    weight: { text: 'Szybkie chudnięcie zwiększa ryzyko kamieni. Lepszy jest spokojny spadek.', warn: 'zbyt szybki spadek wagi' },
    training: { text: 'Zalecane jest 150 minut umiarkowanego ruchu w tygodniu, np. szybki spacer.' },
    food: { text: 'Nie rób długich przerw w jedzeniu. Mniej smażonego i słodyczy. Ilość tłuszczu, także oliwy, ustal z lekarzem lub dietetykiem.', warn: 'dwa pominięte posiłki w jednym dniu albo tłuszcz wyraźnie inny niż w planie' },
    urgent: 'nagły, silny ból brzucha, ból promieniujący do pleców z wymiotami, gorączka z dreszczami, zażółcenie skóry lub oczu. Ból brzucha dłuższy niż 30 minut też wymaga szybkiego kontaktu z lekarzem.',
    source: 'NIDDK, NHS'
  },
  lymph: {
    weight: { title: 'Waga i obwody', text: 'Prawidłowa waga pomaga ograniczyć obrzęk. Mierz obwody zawsze w tym samym miejscu.', warn: 'wyraźnie większy obwód ramienia, uda lub łydki' },
    training: { text: 'Dobre są pływanie, rower i spacery. Zwiększaj wysiłek powoli, a zalecony rękaw lub pończochę noś też przy ćwiczeniach.', warn: 'intensywny lub długi trening' },
    food: { text: 'Tabletek odwadniających nie bierz na własną rękę.' },
    urgent: 'zaczerwieniona, gorąca skóra, narastający ból i obrzęk, gorączka lub dreszcze. To może być zakażenie skóry.',
    source: 'NHS, Lymphoedema Support Network'
  },
  kidney: {
    training: { text: 'Ruch jest zalecany. Rodzaj i ilość ustal z lekarzem.' },
    food: { text: 'Niewskazana jest dieta z dużą ilością białka i soli. Dokładny limit ustala lekarz lub dietetyk.', warn: 'dużo białka w planie tygodnia albo wyraźnie więcej, niż było w planie' },
    source: 'KDIGO 2024'
  },
  antidepressants: {
    weight: { text: 'Niektóre leki zmieniają apetyt i wagę.', warn: 'zmiana wagi wbrew celowi' },
    training: { text: 'Niektóre utrudniają ochładzanie się w upał.', warn: 'latem intensywny lub długi trening' },
    food: { text: 'Dziurawca nie łączy się z tymi lekami, grejpfrut zmienia działanie części z nich, a alkohol nasila senność.', warn: 'w planie jest grejpfrut lub dziurawiec albo zapisany jest alkohol' },
    source: 'NHS, Rethink Mental Illness'
  },
  sleeping: {
    training: { text: 'Senność może trwać jeszcze rano. Po niektórych tabletkach NHS odradza rower i prowadzenie auta przez 12 godzin.', warn: 'trening wcześnie rano' },
    food: { text: 'Alkohol nasila działanie leku i może być groźny.', warn: 'zapisany jest alkohol' },
    source: 'NHS'
  },
  other: {
    weight: { text: 'Zaznacz „Waga” powyżej, żeby dostawać ostrzeżenia.', warn: 'nagła zmiana wagi albo zmiana wbrew celowi' },
    training: { text: 'Zaznacz „Treningi” powyżej, żeby dostawać ostrzeżenia.', warn: 'intensywny lub długi trening' },
    food: { text: 'Zaznacz „Jedzenie” powyżej, żeby dostawać ostrzeżenia.', warn: 'dwa pominięte posiłki w jednym dniu albo makro wyraźnie inne niż w planie' }
  }
};

// Główny składnik leku: nazwa z listy podpowiedzi i to, co wiadomo o nim samym (strony NHS, a gdy skądinąd, jest pole source).
// O dawkę aplikacja nie pyta, bo niczego by z niej nie wyliczyła.
// Trazodon to lek przeciwdepresyjny przepisywany też na sen, więc jest w obu grupach.
const TRAZODON = {
  source: 'polska charakterystyka leku (Trittico CR) i ulotka brytyjska (emc)',
  find: /trazodon/i,
  weight: 'apetyt może wzrosnąć albo spaść, możliwy jest też spadek wagi.',
  training: 'może usypiać, powodować zawroty głowy i spadek ciśnienia przy wstawaniu, więc wstawaj powoli. Bez roweru i prowadzenia auta, dopóki nie wiesz, jak na Ciebie działa.',
  food: 'można brać z jedzeniem lub bez, ale z jedzeniem lub po nim skutki uboczne mogą być rzadsze. Bez alkoholu i dziurawca.'
};
const MEDICINES = {
  antidepressants: {
    Sertralina: { find: /sertralin/i, weight: 'waga może wzrosnąć.', food: 'bez soku grejpfrutowego i alkoholu. Można brać z jedzeniem lub bez.' },
    Escitalopram: { find: /escitalopram/i, weight: 'na początku waga może spaść, a potem wzrosnąć, gdy wraca apetyt.', food: 'można jeść normalnie. Alkohol może nasilać senność. O grejpfrut zapytaj farmaceutę, bo źródła się różnią.' },
    Citalopram: { find: /(?<!es)citalopram/i, weight: 'na początku waga może spaść, a potem wzrosnąć, gdy wraca apetyt.', food: 'można jeść normalnie. Alkohol może nasilać senność. O grejpfrut zapytaj farmaceutę, bo źródła się różnią.' },
    Fluoksetyna: { find: /fluo(ks|x)et[iy]n/i, weight: 'waga może się zmienić, u różnych osób w różną stronę.', food: 'można jeść normalnie, ale bez alkoholu i dziurawca.' },
    Paroksetyna: { find: /paro(ks|x)et[iy]n/i, weight: 'waga może się zmienić, u różnych osób w różną stronę.', food: 'z jedzeniem rzadziej są nudności. Bez alkoholu.' },
    Wenlafaksyna: { find: /[wv]enlafa(ks|x)[iy]n/i, weight: 'waga może się zmienić.', training: 'częste jest mocne pocenie się, więc pij więcej wody.', food: 'bierze się z jedzeniem. Bez alkoholu.' },
    Duloksetyna: { find: /dulo(ks|x)et[iy]n/i, food: 'można brać z jedzeniem lub bez. Bez alkoholu.' },
    Mirtazapina: { source: 'HSE', find: /mirtazapin/i, weight: 'często zwiększa apetyt i wagę. Pomagają regularne porcje i ruch.', training: 'może usypiać. Nie wsiadaj wtedy na rower.', food: 'zamiast kalorycznych przekąsek lepsze są pełne posiłki. Bez alkoholu.' },
    Trazodon: TRAZODON,
    Bupropion: { source: 'NAMI, GoodRx', find: /bupropion/i, weight: 'częsty jest spadek wagi.', training: 'może przyspieszać bicie serca i powodować zawroty głowy.', food: 'alkohol zwiększa ryzyko drgawek.' },
    Amitryptylina: { source: 'Merck Manual, Drugs.com', find: /amitr[iy]pt[iy]lin/i, weight: 'może zwiększać wagę.', food: 'alkohol nasila skutki uboczne, zapytaj o niego lekarza.' }
  },
  sleeping: {
    Zopiklon: { find: /zopi(k|cl)on/i, training: 'bez roweru i prowadzenia auta przez 12 godzin po tabletce, a przy senności dłużej.', food: 'można jeść normalnie, ale bez alkoholu.' },
    Zolpidem: { find: /zolpidem/i, training: 'bez prowadzenia auta przez co najmniej 8 godzin po tabletce, a przy senności dłużej.', food: 'zaraz po jedzeniu może działać wolniej. Bez alkoholu.' },
    Melatonina: { find: /melatonin/i, training: 'jeśli rano czujesz senność lub zawroty głowy, nie wsiadaj na rower.', food: 'zwykłe tabletki 2 godziny przed jedzeniem lub po nim, a te o powolnym uwalnianiu z jedzeniem. Bez alkoholu.' },
    Trazodon: TRAZODON
  }
};
// Składniki rozpoznane we wpisie, może być ich kilka: [['Sertralina', { … }]].
const knownMedicines = (group, name) => Object.entries(MEDICINES[group] || {}).filter(([, { find }]) => find.test(name));

const LIMBS = { arms: 'ramienia', thighs: 'uda', calf: 'łydki' };
const LIMB_CM = 2; // 2 cm to częsty próg różnicy między kończynami; użycie go do zmiany w czasie to założenie aplikacji
const FAST_WEEKLY = 0.01; // zmiana wagi na tydzień
const SUDDEN_KG = 2; // przyrost w kilka dni, od którego radzi się zgłosić do lekarza (Heart Failure Matters)
const MAX_PROTEIN = 1.3; // g na kg wagi dziennie (KDIGO 2024)
const LONG_TRAINING = 60; // minuty; ten próg i następny to założenia aplikacji
const LONG_WALK = 30; // minuty; od tylu spacer też może obniżyć cukier
const TRAINING_STREAK = 4; // dni z rzędu, przy stawach
const NO_REST_STREAK = 6; // dni z rzędu, u każdego: zaleca się co najmniej 1 dzień odpoczynku w tygodniu, więc siódmy ma być wolny
const SHORT_WORKOUT = 15; // minuty; krótszy ruch, np. dojazd rowerem, nie liczy się do przeciążenia (założenie aplikacji)
const MORNING_HOUR = 10; // trening przed tą godziną wypada jeszcze w czasie możliwej porannej senności
const SLOW_CHANGE = 0.02; // zmiana wagi wbrew celowi w ciągu 2–6 tygodni
const LOW_BMI = 18.5; // poniżej waga jest uznawana za zbyt niską
const TREND_MIN = 2; // w tylu dniach tygodnia kalorie albo makro muszą odbiegać od planu (PLAN_OVER i PLAN_UNDER w core.js); ten i następny próg to założenia aplikacji
const TREND_OUTSIDE = 3; // tyle dni z dodatkowym jedzeniem albo tyle podmienionych posiłków w tygodniu
const THYROID_CHANGE = 0.02;
const THYROID_DAYS = 10; // tyle pełnych dni trzeba, żeby bilans coś mówił

function cleanHealth(data) {
  const known = (list, names) => Object.keys(names).filter(key => Array.isArray(list) && list.includes(key));
  const watch = known(data?.watch, HEALTH_PROBLEMS);
  if (!watch.length) return null;
  const text = value => String(value || '').trim().slice(0, HEALTH_NAME_LENGTH);
  const meds = Object.fromEntries(Object.keys(MEDICINES).filter(group => watch.includes(group))
    .map(group => [group, { name: text(data.meds?.[group]?.name) }])
    .filter(([, { name }]) => name));
  const clean = { watch, ...(Object.keys(meds).length ? { meds } : {}) };
  if (!watch.includes('other')) return clean;
  return { ...clean, name: text(data.name), look: known(data.look, HEALTH_LOOK) };
}

const readHealth = () => cleanHealth(reminderData(HEALTH_KEY));

function saveHealth(data) {
  const clean = cleanHealth(data);
  if (clean) localStorage.setItem(HEALTH_KEY, JSON.stringify(clean));
  else localStorage.removeItem(HEALTH_KEY);
}

// Usunięte pola (dawka, urazy, złamania) znikają też z pamięci urządzenia, przy pierwszym otwarciu dowolnej strony.
function forgetOldHealth() {
  if (/"(dose|injury|injuries|fracture|fractures)"/.test(localStorage.getItem(HEALTH_KEY) || '')) saveHealth(readHealth());
}
forgetOldHealth();

const isWatched = (health, problem) => Boolean(health?.watch.includes(problem));
const isLookedAt = (health, area) => isWatched(health, 'other') && health.look.includes(area);
const daysAgo = (now, count) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - count));
const daysApart = (from, to) => Math.round((parseDay(to) - parseDay(from)) / 86400000);
const oneDecimal = value => value.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const healthList = key => { const list = reminderData(key); return Array.isArray(list) ? list : []; };

// Pełne lata w podanym dniu, np. „41 lat”.
const ageOn = (birthDate, day) => Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (day.slice(5) < birthDate.slice(5) ? 1 : 0);
const DAILY_ACTIVITY = 1.2; // zwykły dzień bez treningu: spoczynkowe zużycie energii + 20%
// Wzór Mifflina-St Jeora. Płci aplikacja nie zna, więc bierze środek między wzorami dla kobiet i mężczyzn (do 85 kcal różnicy). null, gdy brakuje danych.
function restingCalories(profile, weight, day) {
  if (!profile?.birthDate || !profile.height || !weight) return null;
  return 10 * weight + 6.25 * profile.height - 5 * ageOn(profile.birthDate, day) - 78;
}

// ---------- Dane ----------

// Wagi od startu pomiarów, od najstarszej.
function healthWeights() {
  const start = reminderData('measurements_profile_v1')?.startDate || '';
  return healthList('measurements_weight_v1')
    .filter(item => isReminderDate(item?.date) && item.value > 0 && item.date >= start)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Wysiłek na potrzeby właścicielki: w „Treningach” i w ostrzeżeniach. Podział na typy (siłowy, cardio…) jest tylko dla dietetyka.
// low, medium i high to te same wartości, które zapisuje formularz. from: kcal na kg wagi na godzinę (MET), granice 3 i 6 według WHO.
const EFFORTS = {
  low: { label: 'lekki', from: 0 },
  medium: { label: 'umiarkowany', from: 3 },
  high: { label: 'intensywny', from: 6 }
};
// Waga z dnia treningu albo wcześniejsza, a gdy takiej nie ma, najstarsza.
const weightOn = (weights, date) => (weights.filter(item => item.date <= date).pop() || weights[0])?.value;
// Klucz z EFFORTS albo pusty tekst, gdy brakuje kalorii, czasu lub wagi. Nazwa się nie liczy, bo może być dowolna.
function trainingEffort({ date, calories, seconds }, weights = healthWeights()) {
  const perHour = calories / weightOn(weights, date) / (seconds / 3600);
  if (!(calories > 0 && seconds > 0 && perHour > 0)) return '';
  return Object.keys(EFFORTS).filter(key => perHour >= EFFORTS[key].from).pop();
}
// Wpis ręczny: najpierw z kalorii, a bez nich to, co wybrano w formularzu.
const manualEffort = (item, weights) => trainingEffort({ date: item.date, calories: item.calories, seconds: 60 * trainingMinutes({ ...item, description: String(item.description || '') }) }, weights)
  || (Object.hasOwn(EFFORTS, item.intensity || '') ? item.intensity : '');
// Treningi według wysiłku: [{ label, some }]. Nieocenione na końcu.
const effortGroups = (list, effortOf) => [...Object.entries(EFFORTS).map(([key, { label }]) => [key, label]), ['', 'bez oceny']]
  .map(([key, label]) => ({ key, label, some: list.filter(item => effortOf(item) === key) })).filter(({ some }) => some.length);

// Wpisy ręczne i kopia ze Stravy w jednej postaci: { date, kind, minutes, hard, run, workout, time }. Godzinę zna tylko Strava.
function healthTrainings() {
  const weights = healthWeights();
  const manual = healthList('measurements_training_v1').filter(item => isReminderDate(item?.date))
    .map(item => ({ date: item.date, kind: item.type === 'walk' ? 'other' : item.type, type: item.type === 'walk' ? 'Walk' : '', minutes: trainingMinutes({ ...item, description: String(item.description || '') }), hard: manualEffort(item, weights) === 'high', text: String(item.description || '') }));
  const copy = readStrava();
  const synced = copy ? mergeStravaDuplicates(copy.activities).map(item => ({ date: item.date, kind: item.kind, type: item.type, minutes: Math.round(item.seconds / 60), hard: trainingEffort(item, weights) === 'high', text: item.name, time: item.local.slice(11), isRun: /^(Run|TrailRun|VirtualRun)$/.test(item.type) })) : [];
  return [...manual, ...synced].map(({ date, kind, type, minutes, hard, text, isRun, time = '' }) => ({
    date, kind, minutes, time, hard,
    run: kind !== 'other' && Boolean(isRun || /bieg/i.test(text)),
    workout: isWorkout({ kind, type, text }) // activity.js: bez spacerów i rozciągania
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
// planned (kcal w planie): null, gdy brakuje danych. macros: porównanie z planem (compareMacros), za mało dopiero w pełnym dniu.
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
  const full = own.length + added.count >= 3 && eatenOwn.length + skipped === own.length && added.eaten === added.count && known && sum.eaten.calories > 0;
  const hasPlan = planned.length >= 3 && planned.every(([, recipe]) => hasMacros(recipe));
  return {
    skipped, full, totals: sum,
    eaten: sum.eaten.calories,
    macros: hasPlan ? compareMacros(sum.planned, sum.eaten, full && areMacrosKnown(Object.fromEntries(planned), week?.eaten?.[day], extras)) : [],
    planned: planned.length >= 3 && planned.every(([, recipe]) => Number(recipe.calories) > 0) ? sum.planned.calories : null,
    protein: hasPlan ? sum.planned.protein : null
  };
}

// Grejpfrut albo dziurawiec w planie od dzisiaj do niedzieli: { food, day, name } albo undefined. Pominiętych dań nie liczy.
function riskyFood(weeks, today) {
  const week = weeks.get(mondayKey(today));
  const list = DAYS.slice((parseDay(today).getDay() + 6) % 7).flatMap(day => {
    const extras = week?.extras?.[day];
    const recipes = Object.entries(week?.meals?.[day] || {})
      .filter(([meal, recipe]) => recipe && !week.skipped?.[day]?.[meal] && !isMealReplaced(extras, meal))
      .map(([meal, recipe]) => applySwaps(recipe, week.swaps?.[day]?.[meal]))
      .map(recipe => ({ day, name: recipe.name, text: [recipe.name, ...(recipe.ingredients || []).map(item => item.name)].join(' ') }));
    return [...recipes, ...Object.values(extras || {}).map(({ name }) => ({ day, name, text: String(name) }))];
  });
  return list.map(({ day, name, text }) => ({ day, name, food: /grejpfrut|grapefruit/i.test(text) ? 'grejpfrut' : /dziurawiec|dziurawca/i.test(text) ? 'dziurawiec' : '' })).find(({ food }) => food);
}

// Alkohol zapisany w danym dniu jako jedzenie spoza bazy. Wino w składnikach dania się nie liczy.
const ALCOHOL = /(^|[^\p{L}])(piw[oa]|win[oa]|prosecco|szampan|wódk[ai]|whisky|whiskey|gin|rum|likier|nalewka|aperol|drinki?)(?!\p{L})/iu;
const dayExtras = (weeks, date) => Object.values(weeks.get(mondayKey(date))?.extras?.[DAYS[(parseDay(date).getDay() + 6) % 7]] || {});
function hasAlcohol(weeks, date) {
  return dayExtras(weeks, date).some(extra => isExtraEaten(extra) && ALCOHOL.test(extra.name) && !/bezalkohol|0 ?%|ocet/i.test(extra.name));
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
  if (Math.abs(change) / earlier.value < THYROID_CHANGE - 1e-6) return false;
  const profile = reminderData('measurements_profile_v1');
  const weeks = plannerWeeks();
  const lastDay = parseDay(last.date);
  const full = Array.from({ length: days }, (_, i) => daysAgo(lastDay, i + 1)).map(date => healthFood(weeks, date)).filter(food => food.full);
  const resting = restingCalories(profile, last.value, last.date);
  if (resting === null || full.length < THYROID_DAYS) return false;
  const ratio = full.reduce((sum, food) => sum + food.eaten, 0) / full.length / (resting * DAILY_ACTIVITY);
  return change > 0 ? ratio < 0.9 && !isPeriodWeek(last.date) : ratio > 1.4;
}

// Cel z „Moich danych”. Bez celu niepokoi tylko wzrost.
const isAgainstGoal = (change, goal) => goal === 'maintain' || (goal === 'gain' ? change < 0 : change > 0);

// Zbyt szybka zmiana i redukcja przy zbyt niskiej wadze ostrzegają każdego, reszta zależy od zaznaczonych problemów.
function weightWarnings(now = new Date(), health = readHealth()) {
  const weights = healthWeights();
  const list = [];
  const { goal: chosenGoal, height } = reminderData('measurements_profile_v1') || {};
  const goal = Object.hasOwn(GOALS, chosenGoal || '') ? chosenGoal : '';
  if (goal === 'loss' && height > 0 && weights.length && weights[weights.length - 1].value / (height / 100) ** 2 < LOW_BMI) {
    return [warning('waga jest już poniżej zakresu uznawanego za prawidłowy, a cel to redukcja wagi. Zanim będziesz dalej ją obniżać, porozmawiaj z lekarzem lub dietetykiem.')];
  }
  const sudden = suddenChange(weights, now);
  if (sudden && sudden.kg > 0 && isWatched(health, 'heart')) {
    list.push(warning(`waga wzrosła o ${oneDecimal(sudden.kg)} kg w ciągu ${inDays(sudden.days)}. Tak nagły wzrost może oznaczać zatrzymanie wody. Skontaktuj się z lekarzem, a przy duszności lub obrzękach od razu.`));
  } else if (sudden && sudden.kg < 0 && isWatched(health, 'gallstones')) {
    list.push(warning(`waga spadła o ${oneDecimal(-sudden.kg)} kg w ciągu ${inDays(sudden.days)}. Tak szybki spadek jest w Twojej sytuacji niekorzystny. Jedz regularnie i powiedz o tym dietetykowi lub lekarzowi.`));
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
  // Wolniejsza zmiana wbrew celowi. Pilnowana tylko przy problemach, które same wpływają na wagę.
  const affectsWeight = ['antidepressants', 'thyroid'].some(problem => isWatched(health, problem)) || isLookedAt(health, 'weight');
  if (!list.length && affectsWeight && Math.abs(span.change) / span.earlier.value >= SLOW_CHANGE - 1e-6
    && isAgainstGoal(span.change, goal) && !(span.change > 0 && isPeriodWeek(span.last.date))) {
    list.push(warning(`waga ${span.change > 0 ? 'wzrosła' : 'spadła'} o ${oneDecimal(Math.abs(span.change))} kg w ciągu ${span.days} dni${goal ? `, a cel to ${GOALS[goal]}` : ''}. Powiedz o tym lekarzowi i niczego nie zmieniaj na własną rękę.`));
  }
  return list;
}

// Ostatni obwód ręki lub nogi porównany z najmniejszym z wcześniejszych 6 tygodni. Zostaje największy wzrost.
function limbWarnings(now = new Date(), health = readHealth()) {
  if (!isWatched(health, 'lymph')) return [];
  const start = reminderData('measurements_profile_v1')?.startDate || '';
  const all = healthList('measurements_circumference_v1').filter(item => isReminderDate(item?.date) && item.date >= start);
  const grown = Object.keys(LIMBS).map(limb => {
    const list = all.filter(item => item[limb] > 0).sort((a, b) => a.date.localeCompare(b.date));
    const last = list.pop();
    if (!last || reminderAge(last.date, now) > 14) return null;
    const least = list.filter(item => item.date < last.date && daysApart(item.date, last.date) <= 42).sort((a, b) => a[limb] - b[limb])[0];
    return least && { limb, cm: Math.round((last[limb] - least[limb]) * 10) / 10, days: daysApart(least.date, last.date) };
  }).filter(item => item?.cm >= LIMB_CM).sort((a, b) => b.cm - a.cm)[0];
  return grown ? [warning(`obwód ${LIMBS[grown.limb]} wzrósł o ${oneDecimal(grown.cm)} cm w ciągu ${inDays(grown.days)}. Zmierz jeszcze raz w tym samym miejscu, a jeśli wynik się powtórzy, powiedz o tym lekarzowi. Przy zaczerwienionej, gorącej skórze lub gorączce zrób to od razu.`)] : [];
}

// Przeciążenie: brak dnia odpoczynku albo intensywne treningi dzień po dniu. Wystarcza do tego 7 dni, bo tyle ma kopia ze Stravy.
// Dlatego nie ma tu porównania z wcześniejszymi tygodniami. streak: ile dni treningów z rzędu trwa do dziś albo do wczoraj.
function trainingLoad(trainings, now) {
  const real = trainings.filter(item => item.workout && !(item.minutes > 0 && item.minutes < SHORT_WORKOUT)); // bez podanego czasu też się liczy
  const isOn = (back, test = () => true) => real.some(item => item.date === daysAgo(now, back) && test(item));
  const from = isOn(0) ? 0 : 1; // dzisiaj można jeszcze odpocząć
  let streak = 0;
  while (isOn(from + streak)) streak += 1;
  const isHard = item => item.hard;
  const reasons = [
    streak >= NO_REST_STREAK && `treningi są już ${streak} dni z rzędu`,
    isOn(from, isHard) && isOn(from + 1, isHard) && 'intensywne treningi były dzień po dniu'
  ].filter(Boolean);
  return { streak, text: reasons.length ? warning(`${reasons.join(', a ')}. ${from ? 'Dziś' : 'Jutro'} odpocznij albo wybierz spokojny spacer. Jeśli zmęczenie, ból mięśni lub gorszy sen nie mijają, zrób dłuższą przerwę.`) : '' };
}

// Przeciążenie ostrzega każdego, reszta zależy od zaznaczonych problemów i dotyczy treningów z dzisiaj i wczoraj.
function trainingWarnings(now = new Date(), health = readHealth()) {
  const trainings = healthTrainings();
  const load = trainingLoad(trainings, now);
  const list = load.text ? [load.text] : [];
  if (!health) return list;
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
    const hungry = recent.find(day => day.items.some(item => isExercise(item) || item.minutes >= LONG_WALK) && healthFood(weeks, day.date).skipped);
    if (hungry) list.push(warning(`${hungry.word} był ruch, a posiłek jest oznaczony ✕. Uważaj na drżenie, poty i osłabienie, także kilka godzin po wysiłku. Postępuj wtedy tak, jak zalecił lekarz.`));
  }
  const run = find(item => item.run);
  if (isWatched(health, 'joints')) {
    const reasons = [
      run && `${run.word} było bieganie`,
      long && `${long.word} trening trwał ${long.item.minutes} min`,
      load.streak >= TRAINING_STREAK && load.streak < NO_REST_STREAK && `treningi są już ${load.streak} dni z rzędu` // dłuższą serię opisuje już ostrzeżenie o przeciążeniu
    ].filter(Boolean);
    if (reasons.length) list.push(warning(`${reasons.join(', ')}. Jeśli ból trwa ponad godzinę po treningu, było za dużo. Łagodniejsze są rower i pływanie.`));
  }
  const demanding = hard || long;
  if (demanding && isWatched(health, 'antidepressants') && [5, 6, 7].includes(now.getMonth())) { // czerwiec–sierpień
    list.push(warning(`${demanding.word} był ${hard ? 'intensywny' : 'długi'} trening, a latem łatwiej o przegrzanie. Pij wodę, ćwicz w chłodzie i przerwij przy zawrotach głowy.`));
  }
  const early = find(item => isExercise(item) && item.time && Number(item.time.slice(0, 2)) < MORNING_HOUR);
  if (early && isWatched(health, 'sleeping')) {
    list.push(warning(`${early.word} trening zaczął się o ${early.item.time}. Jeśli rano czujesz senność, ćwicz później, a na rower i za kierownicę nie wsiadaj, dopóki nie minie.`));
  }
  if (demanding && isWatched(health, 'lymph')) {
    list.push(warning(`${demanding.word} był ${hard ? 'intensywny' : 'długi'} trening. Jeśli ręka lub noga po nim puchnie, boli albo jest cieplejsza, następnym razem zrób mniej i powiedz o tym lekarzowi lub fizjoterapeucie.`));
  }
  if (demanding && isLookedAt(health, 'training')) {
    list.push(warning(`${demanding.word} był ${hard ? 'intensywny' : 'długi'} trening. Obserwuj samopoczucie, a przy dolegliwościach zrób przerwę.`));
  }
  return list;
}

// Teksty mają zachęcać, a nie zawstydzać.
const TREND_NAME = 'niepokojący trend żywieniowy';
const TREND_BACK = [
  'Nie czekaj do poniedziałku, wróć do planu już dziś!',
  'Jeden dobry posiłek i wracasz na właściwą drogę!',
  'Potknięcie to nie porażka. Wróć do planu!'
];
const TREND_PRAISE = [
  'Najtrudniejszy krok już za Tobą. Zrób następny!',
  'Wracasz na właściwą drogę. Tak trzymaj!',
  'Dobre nawyki wracają i to Twoja zasługa!'
];
// Nawyk z bieżącego tygodnia, od poniedziałku do dziś: { stopped, text } albo null.
// stopped: ostatni dzień jest cały zgodny z planem, więc zamiast ostrzeżenia jest pochwała.
function foodTrend(weeks, now) {
  const profile = reminderData('measurements_profile_v1') || {};
  const weights = healthWeights();
  const weight = weights[weights.length - 1]?.value;
  const isThin = weight && profile.height > 0 && weight / (profile.height / 100) ** 2 < LOW_BMI;
  const canGrow = profile.goal === 'gain' || isThin; // więcej jedzenia nie jest wtedy powodem do ostrzeżenia
  // Od dzisiaj wstecz do poniedziałku. Za mało można zjeść dopiero w dniu, w którym wszystko ma ✓ albo ✕, a za dużo także wcześniej.
  const days = Array.from({ length: (now.getDay() + 6) % 7 + 1 }, (_, back) => {
    const date = daysAgo(now, back);
    const food = healthFood(weeks, date);
    const outside = dayExtras(weeks, date).filter(isExtraEaten);
    const day = {
      under: food.full && food.planned !== null && food.eaten < PLAN_UNDER * food.planned,
      over: !canGrow && food.planned !== null && food.eaten > PLAN_OVER * food.planned,
      added: !canGrow && outside.some(({ meal }) => !meal),
      replaced: new Set(outside.map(({ meal }) => meal).filter(Boolean)).size,
      macros: food.macros.map(({ field, over, under }) => ({ field, under, over: over && !canGrow }))
    };
    const isOff = Boolean(day.under || day.over || day.added || day.replaced || day.macros.some(item => item.over || item.under));
    return { ...day, isOff, isGood: food.full && !food.skipped && !isOff };
  });
  const count = key => days.filter(day => day[key]).length;
  const [under, over, added] = ['under', 'over', 'added'].map(count);
  const replaced = days.reduce((sum, day) => sum + day.replaced, 0);
  const isUnder = under >= TREND_MIN;
  // Np. „tłuszczu (2 dni)”. Kalorie i makro z tym samym kłopotem są w jednym powodzie.
  const macrosOff = key => MACRO_FIELDS.map(field => [MACRO_OF[field], days.filter(day => day.macros.some(item => item.field === field && item[key])).length]);
  const often = list => list.filter(([, number]) => number >= TREND_MIN).map(([name, number]) => `${name} (${number}\u00a0dni)`).join(', ');
  const [tooMuch, tooLittle] = [often([['kcal', over], ...macrosOff('over')]), often(macrosOff('under'))];
  const reasons = [
    added >= TREND_OUTSIDE && `dodatki (${added}\u00a0dni)`,
    replaced >= TREND_OUTSIDE && `podmianki (${replaced})`,
    tooMuch && `za dużo ${tooMuch}`,
    tooLittle && `za mało ${tooLittle}`
  ].filter(Boolean);
  if (!isUnder && !reasons.length) return null;

  // Dzisiejszy dzień jeszcze trwa: nie przerywa dobrej serii, dopóki nic nie odbiega od planu.
  const from = days[0].isGood || days[0].isOff ? 0 : 1;
  const end = days.slice(from).findIndex(day => !day.isGood);
  const streak = end < 0 ? days.length - from : end;
  if (streak) {
    const when = streak > 1 ? `Już ${streak} dni z rzędu zgodnie` : `${from ? 'Wczorajszy' : 'Dzisiejszy'} dzień był cały zgodny`;
    return { stopped: true, text: `Brawo, niepokojący trend się zatrzymuje! ${when} z planem. ${TREND_PRAISE[Math.min(streak, TREND_PRAISE.length) - 1]}` };
  }
  if (isUnder) return { stopped: false, text: warning(`${TREND_NAME}. Ten tydzień: za mało jedzenia (${under}\u00a0dni). Grozi to osłabieniem i utratą mięśni. Zadbaj o siebie, zjedz cały następny posiłek! Za duże porcje? Powiedz dietetykowi.`) };
  const back = TREND_BACK[Math.round(parseDay(mondayKey(daysAgo(now, 0))) / (7 * 86400000)) % TREND_BACK.length]; // co tydzień inny
  return { stopped: false, text: warning(`${TREND_NAME}. Ten tydzień: ${reasons.join(', ')}. ${back}`) };
}

// Które makro ma znaczenie przy zaznaczonym problemie. Przy „Inne” z „Jedzenie” każde.
const MACRO_WATCH = { kidney: { protein: ['over'] }, diabetes: { carbs: ['over', 'under'] }, gallstones: { fat: ['over', 'under'] } };

// Dziś albo wczoraj makro wyraźnie inne niż w planie. Przy dwóch ✕ o za małej ilości mówi już osobne ostrzeżenie.
function macroWarning(weeks, now, health) {
  const isImportant = (field, key) => isLookedAt(health, 'food')
    || Object.entries(MACRO_WATCH).some(([problem, fields]) => isWatched(health, problem) && fields[field]?.includes(key));
  const hasGapWarning = isWatched(health, 'gallstones') || isLookedAt(health, 'food');
  const [found] = [['dziś', 0], ['wczoraj', 1]].map(([word, back]) => {
    const food = healthFood(weeks, daysAgo(now, back));
    const list = food.macros.map(item => ({
      ...item,
      over: item.over && isImportant(item.field, 'over'),
      under: item.under && isImportant(item.field, 'under') && !(hasGapWarning && food.skipped >= 2)
    }));
    return { word, text: macroDifference(list) };
  }).filter(({ text }) => text);
  return found ? warning(`${found.word} było ${found.text} niż w planie. W Twojej sytuacji ma to znaczenie, więc wróć do planu. Jeśli się powtarza albo źle się czujesz, powiedz o tym lekarzowi lub dietetykowi.`) : '';
}

function foodWarnings(now = new Date(), health = readHealth()) {
  const weeks = plannerWeeks();
  const trend = foodTrend(weeks, now);
  const list = trend && !trend.stopped ? [trend.text] : [];
  if (!health) return list;
  const today = daysAgo(now, 0);
  if (isWatched(health, 'kidney')) {
    const monday = parseDay(mondayKey(today));
    const protein = Array.from({ length: 7 }, (_, i) => healthFood(weeks, daysAgo(monday, -i)).protein).filter(value => value !== null);
    const weight = healthWeights().pop()?.value;
    const average = protein.reduce((sum, value) => sum + value, 0) / protein.length;
    if (weight && protein.length >= 3 && average / weight > MAX_PROTEIN) {
      list.push(warning(`w planie na ten tydzień jest dużo białka: średnio ${Math.round(average)} g dziennie, czyli ${oneDecimal(average / weight)} g na kg wagi. ${reminderData('measurements_profile_v1')?.goal === 'gain' ? 'Przy budowaniu masy łatwo o nadmiar. ' : ''}Omów to z lekarzem lub dietetykiem.`));
    }
  }
  const macros = macroWarning(weeks, now, health);
  if (macros) list.push(macros);
  const risky = isWatched(health, 'antidepressants') && riskyFood(weeks, today);
  if (risky) list.push(warning(`w planie jest ${risky.food} (${risky.day.toLowerCase()}: ${risky.name}). Zanim to zjesz, zapytaj lekarza lub farmaceutę, czy możesz.`));
  if (isWatched(health, 'antidepressants') || isWatched(health, 'sleeping')) {
    const drink = [['dziś', today], ['wczoraj', daysAgo(now, 1)]].find(([, date]) => hasAlcohol(weeks, date));
    if (drink) list.push(warning(`${drink[0]} jest zapisany alkohol. W Twojej sytuacji jest odradzany, zapytaj o niego lekarza lub farmaceutę.`));
  }
  const noGaps = isWatched(health, 'gallstones');
  if (noGaps || isLookedAt(health, 'food')) {
    const day = [['dziś', today], ['wczoraj', daysAgo(now, 1)]].map(([word, date]) => ({ word, skipped: healthFood(weeks, date).skipped })).find(({ skipped }) => skipped >= 2);
    if (day) list.push(warning(`${day.word} są ${day.skipped} posiłki oznaczone ✕. ${noGaps ? 'Długie przerwy w jedzeniu są w Twojej sytuacji niekorzystne, więc wróć do regularnych posiłków.' : 'Obserwuj samopoczucie i spróbuj wrócić do regularnego jedzenia.'}`));
  }
  return list;
}

// Pełna treść jest na górze modułu, każde ostrzeżenie w osobnej linii. Strona główna i pasek mówią tylko, czego dotyczy.
const WARNING_AREAS = {
  weight: { label: 'waga', page: 'app-measurements.html', warnings: weightWarnings },
  limb: { label: 'obwody', page: 'app-measurements.html', warnings: limbWarnings },
  training: { label: 'treningi', page: 'app-trainings.html', warnings: trainingWarnings },
  food: { label: 'posiłki', page: 'app-recipes.html', warnings: foodWarnings,
    tile: () => foodWarnings().length === 1 && foodTrend(plannerWeeks(), new Date())?.stopped === false && 'Niepokojący trend żywieniowy' } // sam nawyk mówi więcej niż „Ostrzeżenie: posiłki”
};
Object.entries(WARNING_AREAS).forEach(([area, { label, warnings, tile }]) => {
  REMINDERS[`${area}-warning`] = () => warnings().join('\n');
  REMINDERS[`${area}-warning-tile`] = () => warnings().length ? tile?.() || `Ostrzeżenie: ${label}` : '';
});

const foodPraise = () => { const trend = foodTrend(plannerWeeks(), new Date()); return trend?.stopped ? trend.text : ''; };
REMINDERS['food-praise'] = foodPraise;
REMINDERS['food-praise-tile'] = () => foodPraise() && 'Brawo, trend się zatrzymuje!';

// Górny pasek każdego modułu, obok celu. Każde słowo prowadzi do swojego ostrzeżenia.
function renderNavWarnings() {
  const bar = document.querySelector('.nav-warnings');
  const active = Object.entries(WARNING_AREAS).filter(([, { warnings }]) => warnings().length);
  bar.hidden = !active.length;
  bar.innerHTML = active.length ? `<span>${active.length > 1 ? 'Ostrzeżenia' : 'Ostrzeżenie'}: ${active.map(([area, { label, page }]) => `<a href="${page}#${area}-warning" title="Pokaż ostrzeżenie">${label}</a>`).join(', ')}</span>` : '';
}
