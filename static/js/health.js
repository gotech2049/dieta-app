// „Na co uważać” z Ustawień: znane problemy zdrowotne, leki i czerwone ostrzeżenia w modułach.
// Zapis zostaje tylko w tej przeglądarce: klucz „dieta_…” nie trafia do kopii, na GitHub ani do tabeli raportu.
// Do e-maila dla dietetyka wchodzi tylko po kliknięciu właścicielki (healthMessage w dietitian.js).
// Ostrzeżenie nigdy nie wymienia problemu ani leku, bo widać je na ekranie. Progi są ogólne i nie zastępują lekarza.

const HEALTH_KEY = 'dieta_health_v1'; // { watch: ['heart', …], meds: { sleeping: { name } }, injuries: ['knee', …], fractures: { ankle: 'data albo pusto' }, name: 'nazwa przy „Inne”', look: ['weight', …] }
const HEALTH_PROBLEMS = {
  heart: 'Nadciśnienie lub serce',
  diabetes: 'Cukrzyca lub insulinooporność',
  thyroid: 'Tarczyca',
  joints: 'Stawy lub kręgosłup',
  injury: 'Urazy',
  fracture: 'Złamania',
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
    weight: { text: 'Dodatkowe kilogramy obciążają serce i podnoszą ciśnienie. Nagły przyrost może oznaczać zatrzymanie wody.', warn: 'przyrost ponad 2 kg w 7 dni' },
    training: { text: 'Regularny, umiarkowany ruch pomaga obniżyć ciśnienie. Bardzo intensywny wysiłek ustal najpierw z lekarzem.', warn: 'trening interwałowy albo o wysokiej intensywności' },
    food: { text: 'Mniej soli pomaga obniżyć ciśnienie. Soli aplikacja nie liczy.' },
    source: 'NHS, British Heart Foundation, Heart Failure Matters'
  },
  diabetes: {
    weight: { text: 'Przy nadwadze już utrata około 5% wagi poprawia poziom cukru.' },
    training: { text: 'Ruch pomaga utrzymać cukier w normie. Przy insulinie i niektórych tabletkach może go jednak obniżyć za bardzo.', warn: 'ruch w dniu z posiłkiem oznaczonym ✕' },
    food: { text: 'Nie pomijaj posiłków. Bardzo restrykcyjną dietę uzgodnij z lekarzem. Alkohol może obniżyć cukier.' },
    source: 'NHS, NICE'
  },
  thyroid: {
    weight: { text: 'Przy niedoborze hormonów waga może rosnąć, a przy nadmiarze spadać, niezależnie od jedzenia.', warn: 'zmiana o 2% wbrew kaloriom z odhaczonych posiłków (potrzeba 10 pełnych dni, wieku i wzrostu) albo o 2% wbrew celowi w 2–6 tygodni' },
    training: { text: 'Duże zmęczenie może być znakiem, że trzeba sprawdzić hormony, a nie że trening był za krótki.' },
    food: { text: 'Lewotyroksynę bierze się na czczo, 30–60 minut przed śniadaniem i kawą. Między nią a wapniem lub żelazem zachowaj około 4 godzin. Soję jedz w stałej ilości.' },
    source: 'Patient.info'
  },
  joints: {
    weight: { text: 'Niższa waga zmniejsza obciążenie kolan i ból.' },
    training: { text: 'Spacer, rower i pływanie obciążają stawy mniej niż bieganie. Pomagają też ćwiczenia wzmacniające.', warn: 'bieganie, trening od 60 minut albo 4 dni treningów z rzędu' },
    source: 'badanie IDEA (dieta i ruch przy chorobie kolan) i przeglądy badań'
  },
  injury: {
    training: { text: 'Przy zwykłym skręceniu lub naciągnięciu pierwsze 2–3 dni to odpoczynek, chłodzenie i ucisk. Potem ruszaj tym miejscem, gdy ból na to pozwala. Biegania i dużego wysiłku unikaj do 8 tygodni. Po wygojeniu odznacz uraz.', warn: 'przy nogach i plecach bieganie lub intensywny trening, przy plecach i rękach trening siłowy' },
    food: { text: 'Przez pierwsze dni po urazie bez alkoholu.' },
    urgent: 'trzask w chwili urazu, zmieniony kształt, drętwienie, sina lub zimna skóra. Skontaktuj się z lekarzem także wtedy, gdy nie możesz stanąć na nodze albo ból i obrzęk narastają.',
    source: 'NHS. Które treningi obciążają dane miejsce, to założenie aplikacji'
  },
  fracture: {
    weight: { text: 'Zbyt niska waga osłabia kości. Jeśli kość pękła po lekkim upadku, zapytaj lekarza o badanie gęstości kości.' },
    training: { text: 'Ból zwykle mija dużo wcześniej, niż kość odzyska wytrzymałość, więc o powrót do sportu i dźwigania zapytaj lekarza. Po wygojeniu kości wzmacniają spacery i ćwiczenia siłowe.', warn: 'w czasie gojenia wybranego miejsca bieganie, trening siłowy, intensywny lub zajęcia sportowe. Bez daty aplikacja przyjmuje, że kość jeszcze się goi' },
    food: { text: 'Kościom potrzebne są wapń (dorosły około 700 mg dziennie, np. nabiał), białko i witamina D, zimą z suplementu. Ogranicz sól i alkohol, nie pal. Wapnia aplikacja nie liczy.' },
    urgent: 'silny ból po upadku, zmieniony kształt, drętwienie, sina lub zimna skóra, za ciasny gips, a przy żebrach duszność albo narastający ból w klatce piersiowej.',
    source: 'NHS, AAOS'
  },
  gallstones: {
    weight: { text: 'Szybkie chudnięcie i powtarzające się chudnięcie i tycie zwiększają ryzyko kamieni. Lepszy jest spokojny spadek, na początek 5–10% wagi w około 6 miesięcy.', warn: 'spadek ponad 2 kg w 7 dni, a jak u każdego także zmiana szybsza niż 1% na tydzień' },
    training: { text: 'Zalecane jest co najmniej 150 minut umiarkowanego ruchu w tygodniu, np. szybki spacer, i 2 dni ćwiczeń wzmacniających.' },
    food: { text: 'Nie rób długich przerw w jedzeniu. Wybieraj warzywa, owoce, strączki i pełne ziarna, a mniej smażonego i słodyczy. Ilość tłuszczu, także oliwy, ustal z lekarzem lub dietetykiem.', warn: '2 posiłki w jednym dniu oznaczone ✕' },
    urgent: 'nagły, silny ból brzucha, ból promieniujący do pleców z wymiotami, gorączka z dreszczami, zażółcenie skóry lub oczu. Ból brzucha dłuższy niż 30 minut też wymaga szybkiego kontaktu z lekarzem.',
    source: 'NIDDK, NHS'
  },
  lymph: {
    weight: { title: 'Waga i obwody', text: 'Prawidłowa waga pomaga ograniczyć obrzęk. Mierz obwody zawsze w tym samym miejscu, bo waga nie pokaże, że puchnie ręka lub noga.', warn: 'obwód ramienia, uda lub łydki większy o co najmniej 2 cm niż w ciągu ostatnich 6 tygodni (próg aplikacji)' },
    training: { text: 'Ruch pomaga odprowadzać limfę: dobre są pływanie, rower i spacery. Zwiększaj wysiłek powoli. Jeśli masz zalecony rękaw lub pończochę uciskową, noś je przy ćwiczeniach. Gorące kąpiele i sauna mogą nasilać obrzęk.', warn: 'trening intensywny albo od 60 minut' },
    food: { text: 'Pomaga zdrowa, zróżnicowana dieta. Tabletek odwadniających nie bierz na własną rękę.' },
    urgent: 'zaczerwieniona, gorąca skóra, narastający ból i obrzęk, gorączka lub dreszcze. To może być zakażenie skóry.',
    source: 'NHS, Lymphoedema Support Network'
  },
  kidney: {
    training: { text: 'Ruch jest zalecany. Rodzaj i ilość ustal z lekarzem.' },
    food: { text: 'Niewskazana jest dieta z dużą ilością białka i soli. Dokładny limit ustala lekarz lub dietetyk, bywa niższy niż w aplikacji.', warn: 'w planie tygodnia średnio ponad 1,3 g białka na kg wagi dziennie' },
    source: 'KDIGO 2024'
  },
  antidepressants: {
    weight: { text: 'Niektóre leki zmieniają apetyt i wagę.', warn: 'zmiana o co najmniej 2% wbrew celowi w 2–6 tygodni' },
    training: { text: 'Niektóre utrudniają ochładzanie się w upał.', warn: 'od czerwca do sierpnia: trening intensywny albo od 60 minut' },
    food: { text: 'Dziurawca nie łączy się z tymi lekami, grejpfrut zmienia działanie części z nich, a alkohol nasila senność.', warn: 'w planie jest grejpfrut lub dziurawiec albo zapisany jest alkohol' },
    source: 'NHS, Rethink Mental Illness'
  },
  sleeping: {
    training: { text: 'Senność może trwać jeszcze rano. Po niektórych tabletkach NHS odradza rower i prowadzenie auta przez 12 godzin.', warn: 'trening ze Stravy zaczął się przed 10:00' },
    food: { text: 'Alkohol nasila działanie leku i może być groźny.', warn: 'zapisany jest alkohol' },
    source: 'NHS'
  },
  other: {
    weight: { text: 'Zaznacz „Waga” powyżej, a aplikacja będzie jej pilnować.', warn: 'zmiana o ponad 2 kg w 7 dni albo o 2% wbrew celowi w 2–6 tygodni' },
    training: { text: 'Zaznacz „Treningi” powyżej, a aplikacja będzie ich pilnować.', warn: 'trening intensywny albo od 60 minut' },
    food: { text: 'Zaznacz „Jedzenie” powyżej, a aplikacja będzie go pilnować.', warn: '2 posiłki w jednym dniu oznaczone ✕' }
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

// Najczęstsze miejsca urazów (NHS: skręcenia, naciągnięcia, ścięgna). run: bieganie i duży wysiłek, lift: trening siłowy.
const LEG_ADVICE = 'bez biegania, skakania i dużego wysiłku, dopóki się nie wygoi.';
const ARM_ADVICE = 'bez dźwigania, mocnego ściskania i skręcania, jeśli nasilają ból.';
const INJURIES = {
  ankle: { label: 'Kostka lub stopa', run: true, training: LEG_ADVICE },
  knee: { label: 'Kolano', run: true, training: LEG_ADVICE },
  leg: { label: 'Mięśnie nóg', run: true, training: LEG_ADVICE },
  back: { label: 'Plecy', run: true, lift: true, training: 'bez dźwigania, biegania i dużego wysiłku, dopóki się nie wygoi.' },
  hand: { label: 'Nadgarstek lub kciuk', lift: true, training: ARM_ADVICE },
  arm: { label: 'Bark lub łokieć', lift: true, training: ARM_ADVICE }
};

// Zwykły czas gojenia w tygodniach (NHS, a biodro i kręgosłup według ogólnych „3–6 miesięcy” AAOS). Ostrzeżenia trwają do górnej granicy.
const FRACTURES = {
  toe: { label: 'Palec stopy', weeks: 6, time: '4–6 tygodni' },
  ankle: { label: 'Kostka lub stopa', weeks: 8, time: '6–8 tygodni' },
  leg: { label: 'Noga', weeks: 12, time: '6–12 tygodni' },
  hip: { label: 'Biodro lub miednica', weeks: 26, time: 'kilka miesięcy' },
  spine: { label: 'Kręgosłup', weeks: 26, time: 'kilka miesięcy' },
  ribs: { label: 'Żebra', weeks: 6, time: '2–6 tygodni' },
  collarbone: { label: 'Obojczyk', weeks: 8, time: '6–8 tygodni' },
  arm: { label: 'Ręka lub nadgarstek', weeks: 12, time: '6–12 tygodni' }
};
const isHealing = ([place, date], now) => !date || reminderAge(date, now) < FRACTURES[place].weeks * 7;

// Przy urazie i gojącym się złamaniu aplikacja nie zachęca do treningu.
function isRecovering(now = new Date(), health = readHealth()) {
  return isWatched(health, 'injury') || (isWatched(health, 'fracture') && Object.entries(health.fractures || {}).some(item => isHealing(item, now)));
}

// Opis na kartę: ile minęło i czy to jeszcze zwykły czas gojenia.
function fractureText([place, date], now = new Date()) {
  const usual = `Zwykle goi się ${FRACTURES[place].time}, czasem dłużej.`;
  if (!date) return `wpisz datę, a aplikacja policzy czas gojenia. ${usual}`;
  const age = reminderAge(date, now);
  const passed = age < 14 ? (age ? `minęło ${inDays(age).replace('1 dnia', '1 dzień')}` : 'dzisiaj') : `minęło ${Math.floor(age / 7)} tyg.`;
  return `${reminderDate(date)}, ${passed} ${usual} ${isHealing([place, date], now) ? 'To jeszcze czas gojenia.' : 'Ten czas minął, więc aplikacja już o nim nie ostrzega.'}`;
}

const LIMBS = { arms: 'ramienia', thighs: 'uda', calf: 'łydki' };
const LIMB_CM = 2; // 2 cm to częsty próg różnicy między kończynami; użycie go do zmiany w czasie to założenie aplikacji
const FAST_WEEKLY = 0.01; // zmiana wagi na tydzień
const SUDDEN_KG = 2; // przyrost w kilka dni, od którego radzi się zgłosić do lekarza (Heart Failure Matters)
const MAX_PROTEIN = 1.3; // g na kg wagi dziennie (KDIGO 2024)
const LONG_TRAINING = 60; // minuty; ten próg i następny to założenia aplikacji
const LONG_WALK = 30; // minuty; od tylu spacer też może obniżyć cukier
const TRAINING_STREAK = 4; // dni z rzędu
const MORNING_HOUR = 10; // trening przed tą godziną wypada jeszcze w czasie możliwej porannej senności
const SLOW_CHANGE = 0.02; // zmiana wagi wbrew celowi w ciągu 2–6 tygodni
const LOW_BMI = 18.5; // poniżej waga jest uznawana za zbyt niską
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
  const injuries = watch.includes('injury') ? known(data.injuries, INJURIES) : [];
  const isPast = date => isReminderDate(date) && date <= dayKey(new Date());
  const fractures = watch.includes('fracture') ? Object.fromEntries(known(Object.keys(data.fractures || {}), FRACTURES).map(place => [place, isPast(data.fractures[place]) ? data.fractures[place] : ''])) : {};
  const clean = { watch, ...(Object.keys(meds).length ? { meds } : {}), ...(injuries.length ? { injuries } : {}), ...(Object.keys(fractures).length ? { fractures } : {}) };
  if (!watch.includes('other')) return clean;
  return { ...clean, name: text(data.name), look: known(data.look, HEALTH_LOOK) };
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

// Wpisy ręczne i kopia ze Stravy w jednej postaci: { date, kind, minutes, hard, run, time }. Godzinę zna tylko Strava.
function healthTrainings() {
  const manual = healthList('measurements_training_v1').filter(item => isReminderDate(item?.date))
    .map(item => ({ date: item.date, kind: item.type === 'walk' ? 'other' : item.type, minutes: trainingMinutes({ ...item, description: String(item.description || '') }), intensity: item.intensity, text: String(item.description || '') }));
  const copy = readStrava();
  const synced = copy ? mergeStravaDuplicates(copy.activities).map(item => ({ date: item.date, kind: item.kind, minutes: Math.round(item.seconds / 60), text: item.name, time: item.local.slice(11), isRun: /^(Run|TrailRun|VirtualRun)$/.test(item.type) })) : [];
  return [...manual, ...synced].map(({ date, kind, minutes, intensity, text, isRun, time = '' }) => ({
    date, kind, minutes, time,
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
function hasAlcohol(weeks, date) {
  const extras = weeks.get(mondayKey(date))?.extras?.[DAYS[(parseDay(date).getDay() + 6) % 7]];
  return Object.values(extras || {}).some(extra => isExtraEaten(extra) && ALCOHOL.test(extra.name) && !/bezalkohol|0 ?%|ocet/i.test(extra.name));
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
    const hungry = recent.find(day => day.items.some(item => isExercise(item) || item.minutes >= LONG_WALK) && healthFood(weeks, day.date).skipped);
    if (hungry) list.push(warning(`${hungry.word} był ruch, a posiłek jest oznaczony ✕. Uważaj na drżenie, poty i osłabienie, także kilka godzin po wysiłku. Postępuj wtedy tak, jak zalecił lekarz.`));
  }
  const run = find(item => item.run);
  const injured = isWatched(health, 'injury') ? (health.injuries || Object.keys(INJURIES)).map(key => INJURIES[key]) : []; // bez wyboru miejsca pilnuje wszystkich
  const healing = isWatched(health, 'fracture') && Object.entries(health.fractures || {}).some(item => isHealing(item, now));
  const noRun = healing || injured.some(item => item.run);
  const strain = healing && [
    run && `${run.word} było bieganie`,
    hard && `${hard.word} był intensywny trening`,
    ...[['strength', 'był trening siłowy'], ['sport', 'były zajęcia sportowe']].map(([kind, text]) => { const day = find(item => item.kind === kind); return day && `${day.word} ${text}`; })
  ].filter(Boolean);
  if (strain?.length) {
    list.push(warning(`${strain.join(', ')}. W Twojej sytuacji to jeszcze czas gojenia. Ból mija wcześniej, niż wracają siły, więc z takim wysiłkiem poczekaj na zgodę lekarza.`));
  } else if (injured.length) {
    const lift = injured.some(item => item.lift) && find(item => item.kind === 'strength');
    const reasons = [
      noRun && run && `${run.word} było bieganie`,
      noRun && hard && `${hard.word} był intensywny trening`,
      lift && `${lift.word} był trening siłowy`
    ].filter(Boolean);
    if (reasons.length) list.push(warning(`${reasons.join(', ')}. W Twojej sytuacji to może być za wcześnie. Jeśli ból lub obrzęk narasta, zrób przerwę i skontaktuj się z lekarzem.`));
  }
  if (isWatched(health, 'joints')) {
    const active = back => trainings.some(item => item.date === daysAgo(now, back) && isExercise(item));
    const from = active(0) ? 0 : 1; // dzisiaj można jeszcze odpocząć
    let streak = 0;
    while (active(from + streak)) streak += 1;
    const reasons = [
      run && !noRun && `${run.word} było bieganie`, // przy urazie mówi już o tym ostrzeżenie wyżej
      long && `${long.word} trening trwał ${long.item.minutes} min`,
      streak >= TRAINING_STREAK && `treningi są już ${streak} dni z rzędu`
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
      list.push(warning(`w planie na ten tydzień jest dużo białka: średnio ${Math.round(average)} g dziennie, czyli ${oneDecimal(average / weight)} g na kg wagi. ${reminderData('measurements_profile_v1')?.goal === 'gain' ? 'Przy budowaniu masy łatwo o nadmiar. ' : ''}Omów to z lekarzem lub dietetykiem.`));
    }
  }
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

// Paski w modułach i kafelki strony głównej, każde ostrzeżenie w osobnej linii.
const WARNING_AREAS = {
  weight: { label: 'waga', page: 'app-measurements.html', warnings: weightWarnings },
  limb: { label: 'obwody', page: 'app-measurements.html', warnings: limbWarnings },
  training: { label: 'treningi', page: 'app-trainings.html', warnings: trainingWarnings },
  food: { label: 'jedzenie', page: 'app-recipes.html', warnings: foodWarnings }
};
Object.entries(WARNING_AREAS).forEach(([area, { warnings }]) => {
  REMINDERS[`${area}-warning`] = REMINDERS[`${area}-warning-tile`] = () => warnings().join('\n');
});

// Górny pasek każdego modułu, obok celu: tylko czego dotyczy ostrzeżenie. Pełna treść jest w module, a gdy jest ich kilka, na stronie głównej.
function renderNavWarnings() {
  const link = document.querySelector('.nav-warnings');
  const active = Object.entries(WARNING_AREAS).filter(([, { warnings }]) => warnings().length);
  link.hidden = !active.length;
  link.textContent = active.length ? `${active.length > 1 ? 'Ostrzeżenia' : 'Ostrzeżenie'}: ${active.map(([, { label }]) => label).join(', ')}` : '';
  link.href = active.length === 1 ? `${active[0][1].page}#${active[0][0]}-warning` : 'index.html';
}
