// Pomiary i postępy: waga, obwody, treningi i notatki.

const WEIGHT_KEY = 'measurements_weight_v1';
const CIRCUMFERENCE_KEY = 'measurements_circumference_v1';
const TRAINING_KEY = 'measurements_training_v1';
const NOTES_KEY = 'measurements_notes_v1';
const TRAINING_WEEKS_KEY = 'measurements_training_weeks_v1'; // sumy tygodnia dla dietetyka: { id, date: poniedziałek, strength: { count, minutes }, … }
const PROFILE_KEY = 'measurements_profile_v1'; // { birthDate, height, goal, startDate, sentDate }

// Pomiary z dawnego planera. Tylko do odczytu, oryginał zostaje bez zmian.
const LEGACY_WEIGHT_KEY = 'planner-weight-entries';
const LEGACY_CIRCUMFERENCE_KEY = 'planner-circumference-entries';
const LEGACY_IMPORTED_KEY = 'measurements_legacy_imported_v1';

// Kolejność w formularzu, na kafelkach i na liście. Nazwy pól są dawne, żeby starsze pomiary pasowały.
const CIRCUMFERENCE_LABELS = {
  neck: 'Szyja', arms: 'Ramię', chest: 'Klatka piersiowa', waist: 'Talia',
  belly: 'Pas', hips: 'Biodra', thighs: 'Udo', calf: 'Łydka'
};
// Okoliczności z formularza dietetyka, zaznaczane przy notatce.
const NOTE_TAGS = { period: 'miesiączka', illness: 'choroba', stress: 'większy stres', sleep: 'problemy ze spaniem', party: 'impreza' };
const GOALS = { loss: 'redukcja wagi', maintain: 'utrzymanie wagi', gain: 'budowanie masy' };
const TRAINING_LABELS = { strength: 'siłowy', cardio: 'cardio', interval: 'interwałowy', sport: 'zajęcia zorganizowane', flexibility: 'elastyczność', other: 'inne' };
const REPORT_TRAININGS = ['strength', 'cardio', 'interval', 'sport']; // te rodzaje są w tabeli dietetyka
const REPORT_LIMITS = { count: 50, minutes: 5000 };
const REPORT_WEEKS = 3; // tyle ostatnich tygodni od razu w oknie „Dla dietetyka”
const SEND_EVERY_DAYS = 14; // jak w formularzu dietetyka
const INTENSITY_LABELS = { low: 'niska', medium: 'średnia', high: 'wysoka' };
const DOUBLE_READING_KEY = 'measurements_double_reading_v1'; // „Mierzę dwa razy”, osobno na każdym urządzeniu
const READING_LIMIT = 1; // cm: przy większej różnicy potrzebny jest trzeci pomiar
const CHART_SERIES = { weight: 'Waga', ...CIRCUMFERENCE_LABELS };
const seriesUnit = series => series === 'weight' ? 'kg' : 'cm';
const CHART_RANGE_MONTHS = { month: 1, quarter: 3, year: 12 };

// Data lokalna. toISOString() liczy w UTC, więc po północy dawałoby poprzedni dzień.
const dayKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const parseDay = key => new Date(key + 'T00:00:00');
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDay(value).getTime());
const byDate = list => [...list].sort((a, b) => a.date.localeCompare(b.date));
const formatKg = value => String(Math.round(value * 10) / 10).replace('.', ',');
// Różnica ze znakiem, np. „−0,8”. Pusty tekst = bez zmian.
const formatDifference = value => {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? '' : `${rounded > 0 ? '+' : '−'}${formatKg(Math.abs(rounded))}`;
};
// Zmiana słowami, np. „ubytek 0,8 kg”.
const describeLoss = (value, unit) => {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 'bez zmian' : `${rounded < 0 ? 'ubytek' : 'przyrost'} ${formatKg(Math.abs(rounded))} ${unit}`;
};
// Zmiana obwodu mniejsza niż dokładność taśmy to nie zmiana: 0,5 cm dla jednego obwodu, 1 cm dla sumy.
const CM_ERROR = 0.5;
const CM_TOTAL_ERROR = 1;
const isNoise = (value, limit) => Math.round(Math.abs(value) * 10) / 10 < limit;
const describeCm = (value, limit) => isNoise(value, limit) ? 'bez wyraźnej zmiany' : describeLoss(value, 'cm');
const lossTitle = (value, what) => Math.round(value * 10) === 0 ? `Zmiana ${what}` : `${value < 0 ? 'Ubytek' : 'Przyrost'} ${what}`;
const formatChange = (value, unit = 'kg') => {
  const difference = formatDifference(value);
  return difference ? `${difference} ${unit}` : 'bez zmian';
};

// Tydzień od poniedziałku do niedzieli, numer według ISO.
const weekOf = key => {
  const start = parseDay(key);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const thursday = new Date(start);
  thursday.setDate(thursday.getDate() + 3);
  const firstDay = new Date(thursday.getFullYear(), 0, 1);
  const week = Math.floor(Math.round((thursday - firstDay) / 86400000) / 7) + 1;
  return { start: dayKey(start), end: dayKey(end), week, year: thursday.getFullYear() };
};

// Tylko znane pola i typy. Zwraca pola wpisu bez id i daty albo null.
const MEASUREMENT_CLEANERS = (() => {
  const text = value => typeof value === 'string' ? value : '';
  return {
    weights: item => {
      const value = Number(item.value);
      return value > 0 && Number.isFinite(value) ? { value, note: text(item.note) } : null;
    },
    circumferences: item => {
      const fields = {};
      Object.keys(CIRCUMFERENCE_LABELS).forEach(field => {
        const value = Number(item[field]);
        if (value > 0 && Number.isFinite(value)) fields[field] = value;
      });
      return Object.keys(fields).length ? fields : null;
    },
    trainings: item => text(item.description)
      ? { type: text(item.type), description: item.description, intensity: text(item.intensity) }
      : null,
    notes: item => {
      const tags = Object.keys(NOTE_TAGS).filter(tag => Array.isArray(item.tags) && item.tags.includes(tag));
      return text(item.text) || tags.length ? { text: text(item.text), ...(tags.length ? { tags } : {}) } : null;
    },
    summaries: item => {
      const fields = {};
      REPORT_TRAININGS.forEach(type => {
        const { count, minutes } = item[type] || {};
        const number = (value, max) => Number.isInteger(value) && value > 0 && value <= max ? value : 0;
        const clean = { count: number(count, REPORT_LIMITS.count), minutes: number(minutes, REPORT_LIMITS.minutes) };
        if (clean.count || clean.minutes) fields[type] = clean;
      });
      return Object.keys(fields).length && weekOf(item.date).start === item.date ? fields : null;
    }
  };
})();
// Identyfikator trafia do kodu strony, więc dopuszczamy tylko litery, cyfry i „_”.
const MEASUREMENT_ID = /^[a-z]_\w+$/;

function cleanProfile(profile) {
  const { birthDate, goal, startDate, sentDate } = profile || {};
  const height = Number(profile?.height);
  const clean = {
    ...(isDay(birthDate) && birthDate >= '1900-01-01' && birthDate <= dayKey(new Date()) ? { birthDate } : {}),
    ...(height >= 50 && height <= 250 ? { height } : {}),
    ...(Object.hasOwn(GOALS, goal) ? { goal } : {}),
    ...(isDay(startDate) && startDate <= dayKey(new Date()) ? { startDate } : {}),
    ...(isDay(sentDate) && sentDate <= dayKey(new Date()) ? { sentDate } : {})
  };
  return Object.keys(clean).length ? clean : null;
}

function readProfile() {
  return cleanProfile(JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'));
}

function saveProfile(profile) {
  if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  else localStorage.removeItem(PROFILE_KEY);
}

// Pełne lata w podanym dniu, np. „41 lat”.
function describeAge(birthDate, today = dayKey(new Date())) {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
  const few = years % 10 >= 2 && years % 10 <= 4 && !(years % 100 >= 12 && years % 100 <= 14);
  return `${years} ${years === 1 ? 'rok' : few ? 'lata' : 'lat'}`;
}

function openMailDraft(subject, body) {
  const link = document.createElement('a');
  link.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  link.click();
}

// Suma zmian obwodów zmierzonych w obu pomiarach, jak w tabeli dla dietetyka. null = nic wspólnego.
function circumferenceDifference(entry, earlier) {
  const fields = Object.keys(CIRCUMFERENCE_LABELS).filter(field => entry?.[field] && earlier?.[field]);
  return fields.length ? fields.reduce((sum, field) => sum + entry[field] - earlier[field], 0) : null;
}

const daysBetween = (from, to) => Math.round((parseDay(to) - parseDay(from)) / 86400000);

// Jeden odczyt zostaje, z dwóch jest średnia, z trzech środkowy. null = odczyty za bardzo się różnią.
function combineReadings(readings) {
  const values = readings.filter(value => value > 0).sort((a, b) => a - b);
  if (values.length < 2) return values[0] || 0;
  if (values.length === 3) return values[1];
  const [low, high] = values;
  return Math.round((high - low) * 10) / 10 > READING_LIMIT ? null : Math.round((low + high) * 5) / 10;
}

// Najbliższy w czasie pomiar, od którego nowa wartość różni się podejrzanie mocno, albo null.
// Im dłuższa przerwa, tym większa zmiana jest możliwa: 3 kg lub 4 cm plus trochę na każdy tydzień.
function suspiciousChange(entries, date, value, unit) {
  const nearest = entries.reduce((best, entry) => !best || Math.abs(daysBetween(entry.date, date)) < Math.abs(daysBetween(best.date, date)) ? entry : best, null);
  if (!nearest) return null;
  const weeks = Math.abs(daysBetween(nearest.date, date)) / 7;
  const limit = Math.min(15, unit === 'kg' ? 3 + weeks : 4 + weeks * 0.7);
  return Math.abs(value - nearest.value) > limit ? nearest : null;
}

// Kilka wersji każdego komentarza. Najczęstsze sytuacje mają ich pięć, a rady zdrowotne celowo po jednej.
const COMMENTS = {
  low: () => ['Waga jest poniżej zakresu uznawanego za prawidłowy przy tym wzroście. Zanim będziesz dalej ją obniżać, porozmawiaj z dietetykiem lub lekarzem.'],
  fast: () => ['Waga spada dość szybko, ponad 1% tygodniowo. Daj o tym znać dietetykowi. Spokojniejsze tempo jest łatwiejsze do utrzymania i lepiej chroni mięśnie.'],
  first: () => ['Pierwszy pomiar jest zapisany, to dobry początek. Następny za tydzień pokaże kierunek.'],
  old: ({ days }) => [
    `Ostatni pomiar jest sprzed ${days} dni. Bez wyrzutów: nowy pokaże, gdzie teraz jesteś.`,
    `Od ostatniego pomiaru minęło ${days} dni. Wystarczy jeden nowy, żeby wrócić na bieżąco.`,
    `${days} dni bez pomiaru to nic straconego. Zmierz się, kiedy będzie Ci wygodnie, najlepiej rano.`
  ],
  noGoal: () => ['Pojedynczy pomiar to tylko punkt, liczy się kierunek z kilku tygodni. Ustaw cel obok wieku i wzrostu, a komentarz będzie do niego dopasowany.'],
  steady: () => [
    'Waga trzyma się blisko początkowej, dokładnie o to chodzi. Małe wahania są normalne.',
    'Stabilnie. Utrzymanie wagi to też praca, i widać ją w wynikach.',
    'Wszystko w granicach zwykłych wahań. Obecny sposób jedzenia dobrze Ci służy.'
  ],
  drifted: ({ total }) => [
    `Waga odeszła od początkowej: ${total}. Jeśli utrzyma się tak przez kilka tygodni, omów to z dietetykiem.`,
    `Od początku: ${total}. To jeszcze nie powód do zmartwień, ale warto wspomnieć o tym dietetykowi.`,
    `Różnica od początku to ${total}. Sprawdź, czy ostatnio nie zmieniły się posiłki, ruch albo sen.`
  ],
  gaining: () => [
    'Waga rośnie zgodnie z celem. Regularny trening siłowy pomaga, żeby przybywało mięśni.',
    'Kolejny krok w stronę celu. Zadbaj też o sen, bo wtedy ciało się odbudowuje.',
    'Masa idzie w górę. Zerkaj też na obwody, one pokażą, gdzie przybywa.'
  ],
  notGaining: () => [
    'Waga na razie nie rośnie. Budowanie masy wymaga czasu. Jeśli potrwa to 3–4 tygodnie, zapytaj dietetyka o jadłospis.',
    'Bez wzrostu w tym pomiarze. Sprawdź, czy udaje Ci się jeść wszystkie zaplanowane posiłki.',
    'Masa buduje się powoli i nierówno. Porównuj raczej miesiące niż tygodnie.'
  ],
  period: () => [
    'Waga jest wyższa, ale w tym tygodniu zaznaczona jest miesiączka. Organizm często zatrzymuje wtedy wodę. Porównaj z następnym tygodniem.',
    'W czasie miesiączki waga często na chwilę rośnie. To zwykle woda, a nie krok wstecz.',
    'Miesiączka potrafi zamazać wynik. Najlepiej porównać go z tym samym momentem poprzedniego cyklu.'
  ],
  hardWeek: () => [
    'To był trudniejszy tydzień, a choroba, stres i słaby sen potrafią chwilowo podnieść wagę. Zadbaj o odpoczynek, następny pomiar powie więcej.',
    'Przy tym, co było w tym tygodniu, waga ma prawo być wyższa. Teraz najważniejszy jest spokój i sen.',
    'Trudne tygodnie się zdarzają i nie przekreślają planu. Wystarczy wrócić do niego małym krokiem.'
  ],
  bothDown: () => [
    'Ubywa i kilogramów, i centymetrów. To, co robisz, działa. Trzymaj ten rytm.',
    'Waga i obwody zgodnie idą w dół. Tak wygląda konsekwencja w liczbach.',
    'Podwójny postęp: lżej na wadze i luźniej w ubraniach. Doceń to.',
    'Kilogramy i centymetry znikają razem. Nie trzeba przyspieszać, to tempo wystarczy.',
    'Kolejny dobry pomiar. Zastanów się, co w tym tygodniu pomogło najbardziej, i powtórz to.'
  ],
  cmDown: () => [
    'Waga prawie się nie rusza, ale centymetrów ubywa. To też postęp: ciało się zmienia, choć waga tego nie pokazuje.',
    'Taśma widzi więcej niż waga: obwody są mniejsze. Właśnie dlatego warto je mierzyć.',
    'Kilogramy stoją, a centymetry nie. Ubrania pewnie już to potwierdzają.',
    'Waga robi sobie przerwę, sylwetka nie. Obwody dalej spadają.',
    'Mniej w obwodach przy podobnej wadze to dobry znak, zwłaszcza gdy ćwiczysz.'
  ],
  weightDown: () => [
    'Waga idzie w dół spokojnym krokiem. Takie tempo najłatwiej utrzymać na dłużej.',
    'Mniej na wadze niż poprzednio. Małe kroki sumują się szybciej, niż się wydaje.',
    'Kierunek się zgadza. Dalej wystarczy to, co robisz teraz.',
    'Kolejny spadek na koncie. Zmierz też obwody, żeby zobaczyć pełny obraz.',
    'Dobra robota. Nie musi być idealnie, ważne, że jest regularnie.'
  ],
  upButLower: ({ total }) => [
    `Ostatnio w górę, ale od początku to nadal ${total}. Jeden pomiar tego nie przekreśla.`,
    `Małe odbicie na drodze, która prowadzi w dół: od początku ${total}.`,
    `Spójrz szerzej: od początku ${total}. Pojedynczy tydzień to tylko wahnięcie.`,
    `Waga lubi zygzaki. Najważniejsze, że od początku jest ${total}.`,
    `Ten pomiar jest wyższy, a cały wynik nadal dobry: ${total} od początku.`
  ],
  up: () => [
    'Waga jest wyższa niż ostatnio. Dzienne wahania o 1–2 kg to często woda i sól. Jeśli wzrost utrzyma się 3–4 tygodnie, omów to z dietetykiem.',
    'Tym razem więcej. Zanim wyciągniesz wnioski, poczekaj na kolejny pomiar o tej samej porze.',
    'Wyższy wynik to informacja, nie ocena. Pomyśl, co było inne w tym tygodniu: posiłki, sen, ruch?',
    'Waga podskoczyła. Słony posiłek albo późna kolacja potrafią to zrobić na dzień czy dwa.',
    'Nie każdy tydzień idzie w dół. Wybierz jedną małą rzecz na najbliższe dni i zacznij od niej.'
  ],
  cmUp: () => [
    'Obwody są trochę większe. Przy taśmie łatwo o pół centymetra różnicy na każdym miejscu, więc poczekaj na kolejny pomiar.',
    'Trochę więcej w obwodach. Sprawdź, czy taśma była w tym samym miejscu i tak samo napięta.',
    'Większe obwody z jednego pomiaru to jeszcze nie kierunek. Następnym razem zmierz każde miejsce dwa razy.'
  ],
  flat: () => [
    'Postój jest normalną częścią drogi. Rób dalej swoje i mierz się o tej samej porze.',
    'Bez większych zmian. Czasem ciało potrzebuje chwili, zanim pokaże efekt.',
    'Wynik podobny jak ostatnio. Utrzymanie tego, co już jest, też się liczy.',
    'Spokojny tydzień na wadze. Jeśli postój potrwa ponad miesiąc, zapytaj dietetyka, co można zmienić.',
    'Liczby stoją, ale nawyki zostają. To one zrobią różnicę za kilka tygodni.'
  ]
};

// Rozpoznaje sytuację. Nie chwali szybkiego chudnięcia i nie ocenia pojedynczego pomiaru.
// weights i circumferences: od pomiaru początkowego, według dat. Zwraca { kind, day, values } albo null.
function progressSituation({ weights, circumferences, notes = [], profile, today = dayKey(new Date()) }) {
  const tenth = value => value === null ? null : Math.round(value * 10) / 10;
  const [weight, earlierWeight] = [...weights].reverse();
  const [circ, earlierCirc] = [...circumferences].reverse();
  if (!weight && !circ) return null;
  const day = [weight?.date, circ?.date].filter(Boolean).sort().pop();
  const kg = weight && earlierWeight ? tenth(weight.value - earlierWeight.value) : null;
  const cm = tenth(circumferenceDifference(circ, earlierCirc));
  const totalKg = weight ? tenth(weight.value - weights[0].value) : 0;
  const values = { total: describeLoss(totalKg, 'kg'), days: daysBetween(day, today) };
  const situation = kind => ({ kind, day, values });
  const { goal, height } = profile || {};

  // Najpierw zdrowie, niezależnie od celu.
  if (weight && height && goal !== 'gain' && weight.value / (height / 100) ** 2 < 18.5) return situation('low');
  const reference = weight && [...weights].reverse().find(item => daysBetween(item.date, weight.date) >= 14);
  if (reference && daysBetween(reference.date, weight.date) <= 42) {
    const weekly = (weight.value - reference.value) / reference.value / (daysBetween(reference.date, weight.date) / 7);
    if (weekly < -0.01) return situation('fast');
  }
  if (kg === null && cm === null) return situation('first');
  if (values.days > 14) return situation('old');
  if (!goal) return situation('noGoal');

  const down = (value, limit) => value !== null && value <= -limit;
  const up = (value, limit) => value !== null && value >= limit;
  if (goal === 'maintain') return situation(weight && Math.abs(totalKg) > weights[0].value * 0.02 ? 'drifted' : 'steady');
  if (goal === 'gain') return situation(up(kg, 0.1) ? 'gaining' : 'notGaining');

  if (up(kg, 0.1)) {
    const week = weekOf(weight.date);
    const tags = new Set(notes.filter(n => n.date >= week.start && n.date <= week.end).flatMap(n => n.tags || []));
    if (tags.has('period')) return situation('period');
    if (tags.has('illness') || tags.has('stress') || tags.has('sleep')) return situation('hardWeek');
  }
  if (down(kg, 0.1) && down(cm, CM_TOTAL_ERROR)) return situation('bothDown');
  if (!down(kg, 0.3) && down(cm, CM_TOTAL_ERROR)) return situation('cmDown');
  if (down(kg, 0.1)) return situation('weightDown');
  if (up(kg, 0.1)) return situation(down(totalKg, 0.1) ? 'upButLower' : 'up');
  return situation(kg === null && up(cm, CM_TOTAL_ERROR) ? 'cmUp' : 'flat');
}

// Wersja zależy od tygodnia pomiaru: ten sam pomiar ma wszędzie ten sam komentarz, a kolejny tydzień inny.
function progressComment(data) {
  const situation = progressSituation(data);
  if (!situation) return '';
  const versions = COMMENTS[situation.kind](situation.values);
  const week = Math.round(parseDay(weekOf(situation.day).start) / (7 * 86400000));
  return versions[week % versions.length];
}

let app = {
  weights: [],
  circumferences: [],
  trainings: [],
  notes: [],
  summaries: [], // treningi w tygodniu, wpisane w oknie „Dla dietetyka”
  currentTab: 'weight',
  editedId: null, // wpis otwarty w oknie do poprawy, null = nowy
  editedNoteId: null,
  messageTimer: null,
  currentChartRange: 'quarter',
  chartSeries: 'weight', // albo pole obwodu, np. 'waist', albo 'all'

  init() {
    this.loadData();
    this.importLegacyData();
    this.fixIds();
    this.refresh();
    document.getElementById('import-file').addEventListener('change', (e) => this.handleImport(e));
    document.getElementById('profile-goal').innerHTML = `<option value="">nie wybrano</option>${Object.entries(GOALS).map(([goal, label]) => `<option value="${goal}">${label}</option>`).join('')}`;
    const series = document.getElementById('chart-series');
    series.innerHTML = `<option value="all">Wszystkie parametry</option>${Object.entries(CHART_SERIES).map(([value, label]) => `<option value="${value}">${label} (${seriesUnit(value)})</option>`).join('')}`;
    series.value = this.chartSeries;
    series.addEventListener('change', () => this.showSeries(series.value));
    this.addExtraReadings();
    const addMessage = document.getElementById('dietitian-add-message');
    addMessage.addEventListener('change', () => {
      const message = document.getElementById('dietitian-message');
      message.classList.toggle('hidden', !addMessage.checked);
      if (addMessage.checked) message.focus();
    });
    document.getElementById('dietitian-weeks').addEventListener('change', event => this.saveReportWeek(event.target.closest('[data-week]')));
    document.getElementById('dietitian-start').addEventListener('change', () => this.renderReportWeeks());
    window.addEventListener('resize', () => this.drawChart());
    // Zapis w drugiej karcie: wczytaj go, żeby następny zapis stąd nie usunął tamtego wpisu.
    window.addEventListener('storage', () => {
      this.loadData();
      this.refresh();
    });
    const chart = document.getElementById('weight-chart');
    chart.addEventListener('pointermove', event => this.showChartPoint(event));
    chart.addEventListener('pointerdown', event => this.showChartPoint(event));
    chart.addEventListener('pointerleave', () => this.hideChartPoint());
    document.getElementById('note-tags').innerHTML = Object.entries(NOTE_TAGS).map(([tag, label]) => `<label><input type="checkbox" value="${tag}" />${label}</label>`).join('');
    this.setTodayDate();
  },

  refresh() {
    this.render();
    this.drawChart();
    this.updateMetrics();
  },

  setTodayDate(kinds = ['weight', 'circumference', 'training', 'note']) {
    const today = dayKey(new Date());
    kinds.forEach(kind => {
      const input = document.getElementById(`${kind}-date`);
      input.value = today;
      if (kind === 'weight' || kind === 'circumference') input.max = today; // pomiar nie może być z przyszłości
    });
  },

  loadData() {
    this.weights = JSON.parse(localStorage.getItem(WEIGHT_KEY) || '[]');
    this.circumferences = JSON.parse(localStorage.getItem(CIRCUMFERENCE_KEY) || '[]');
    this.trainings = JSON.parse(localStorage.getItem(TRAINING_KEY) || '[]');
    this.notes = JSON.parse(localStorage.getItem(NOTES_KEY) || '[]');
    this.summaries = JSON.parse(localStorage.getItem(TRAINING_WEEKS_KEY) || '[]');
  },

  saveData() {
    localStorage.setItem(WEIGHT_KEY, JSON.stringify(this.weights));
    localStorage.setItem(CIRCUMFERENCE_KEY, JSON.stringify(this.circumferences));
    localStorage.setItem(TRAINING_KEY, JSON.stringify(this.trainings));
    localStorage.setItem(NOTES_KEY, JSON.stringify(this.notes));
    localStorage.setItem(TRAINING_WEEKS_KEY, JSON.stringify(this.summaries));
  },

  // Jednorazowo dołącza wagę i obwody zapisane kiedyś w planerze.
  importLegacyData() {
    if (localStorage.getItem(LEGACY_IMPORTED_KEY)) return;
    const read = key => {
      try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    };
    const entryDay = entry => {
      const date = entry?.timestamp ? new Date(entry.timestamp) : null;
      return date && !Number.isNaN(date.getTime()) ? dayKey(date) : entry?.date;
    };
    const added = this.mergeEntries({
      weights: read(LEGACY_WEIGHT_KEY).map(entry => ({ date: entryDay(entry), value: Number(entry?.value), note: '' })),
      circumferences: read(LEGACY_CIRCUMFERENCE_KEY).map(entry => ({
        date: entryDay(entry),
        waist: entry?.waist, hips: entry?.hips, chest: entry?.bust, arms: entry?.arm, thighs: entry?.thigh,
        belly: entry?.belly, neck: entry?.neck, calf: entry?.calf
      }))
    });
    if (added) {
      this.saveData();
      this.showMessage(`Dołączono pomiary z dawnego planera: ${added}`, 'success');
    }
    localStorage.setItem(LEGACY_IMPORTED_KEY, new Date().toISOString());
  },

  // Dodaje tylko brakujące wpisy, niczego nie usuwa ani nie zmienia. Zwraca liczbę dodanych.
  mergeEntries(data) {
    let added = 0;
    Object.entries(MEASUREMENT_CLEANERS).forEach(([kind, clean]) => {
      const list = this[kind];
      const ids = new Set(list.map(item => item.id));
      const contentKey = item => JSON.stringify([item.date, clean(item)]);
      const contents = new Set(list.map(contentKey));
      (Array.isArray(data[kind]) ? data[kind] : []).forEach(item => {
        const fields = item && isDay(item.date) ? clean(item) : null;
        if (!fields || ids.has(item.id) || contents.has(contentKey(item))) return;
        const id = MEASUREMENT_ID.test(item.id) ? item.id : this.newId(kind[0]);
        list.push({ id, date: item.date, ...fields });
        ids.add(id);
        contents.add(contentKey(item));
        added++;
      });
    });
    return added;
  },

  // Stare lub powtórzone identyfikatory zamienia na nowe, bo po nich rozpoznajemy wpisy przy synchronizacji.
  fixIds() {
    let changed = false;
    Object.keys(MEASUREMENT_CLEANERS).forEach(kind => {
      const seen = new Set();
      this[kind].forEach(item => {
        if (!MEASUREMENT_ID.test(item.id) || seen.has(item.id)) {
          item.id = this.newId(kind[0]);
          changed = true;
        }
        seen.add(item.id);
      });
    });
    if (changed) this.saveData();
  },

  newId(prefix) {
    this.idCounter = (this.idCounter || 0) + 1;
    return `${prefix}_${Date.now()}_${this.idCounter}`;
  },

  showSeries(series) {
    this.chartSeries = series;
    document.getElementById('chart-series').value = series;
    this.drawChart();
  },

  // Wartości jednej serii wykresu: [{ date, value }].
  seriesEntries(series) {
    return series === 'weight'
      ? this.weights
      : this.circumferences.filter(c => c[series]).map(c => ({ id: c.id, date: c.date, value: c[series] }));
  },

  // Mały wykres dla każdego parametru. Wspólny czas i ta sama wysokość 1 cm lub 1 kg, więc nachylenia można porównywać.
  drawAllCharts() {
    const area = document.getElementById('all-charts');
    const all = Object.keys(CHART_SERIES)
      .filter(series => this.seriesEntries(series).length)
      .map(series => ({ series, data: this.getFilteredEntries(this.seriesEntries(series)) }));
    document.getElementById('chart-preview').textContent = all.length
      ? 'Zmiana w wybranym okresie. Kliknij parametr, aby go powiększyć.'
      : 'Dodaj pierwszy pomiar, a pojawią się tu wykresy.';
    area.innerHTML = all.map(({ series, data }) => {
      const last = data[data.length - 1];
      const unit = seriesUnit(series);
      return `
        <button type="button" class="mini-chart" data-click="app.showSeries('${series}')">
          <span class="mini-name">${CHART_SERIES[series]}</span>
          <span class="mini-value">${last ? `${formatKg(last.value)} ${unit}` : '–'}</span>
          <svg aria-hidden="true"></svg>
          <span class="mini-change">${!last ? 'brak w tym okresie' : data.length > 1 ? formatChange(last.value - data[0].value, unit) : 'jeden pomiar'}</span>
        </button>`;
    }).join('');

    const times = all.flatMap(({ data }) => data.map(d => parseDay(d.date).getTime()));
    const firstTime = Math.min(...times);
    const timeSpan = Math.max(...times) - firstTime;
    const middles = all.map(({ data }) => {
      const values = data.map(d => d.value);
      return { middle: (Math.max(...values) + Math.min(...values)) / 2, range: Math.max(...values) - Math.min(...values) };
    });
    const valueSpan = Math.max(2, ...middles.map(({ range }) => range).filter(Number.isFinite));
    area.querySelectorAll('svg').forEach((svg, i) => {
      const { data } = all[i];
      const width = svg.clientWidth;
      const height = svg.clientHeight;
      if (!width || !data.length) return;
      const points = data.map(d => ({
        x: timeSpan ? 5 + (parseDay(d.date).getTime() - firstTime) / timeSpan * (width - 10) : width / 2,
        y: height / 2 - (d.value - middles[i].middle) / valueSpan * (height - 10)
      }));
      const end = points[points.length - 1];
      svg.innerHTML = `<polyline points="${points.map(p => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#52e5d1" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /><circle cx="${end.x}" cy="${end.y}" r="4" fill="#52e5d1" />`;
    });
  },

  getFilteredEntries(entries) {
    const sorted = byDate(entries);
    const months = CHART_RANGE_MONTHS[this.currentChartRange];
    if (!months) return sorted;
    const start = new Date();
    start.setMonth(start.getMonth() - months);
    return sorted.filter(w => w.date >= dayKey(start));
  },

  drawChart() {
    const chart = document.getElementById('weight-chart');
    const preview = document.getElementById('chart-preview');
    const showAll = this.chartSeries === 'all';
    chart.hidden = showAll;
    document.getElementById('all-charts').hidden = !showAll;
    if (showAll) {
      this.hideChartPoint();
      this.chartPoints = [];
      this.drawAllCharts();
      return;
    }
    const entries = this.seriesEntries(this.chartSeries);
    const data = this.getFilteredEntries(entries);
    const isWeight = this.chartSeries === 'weight';
    const unit = seriesUnit(this.chartSeries);
    const seriesName = CHART_SERIES[this.chartSeries];
    this.hideChartPoint();
    this.chartPoints = [];

    if (data.length) {
      const last = data[data.length - 1];
      const change = data.length > 1 ? ` | Zmiana w tym okresie: ${formatChange(last.value - data[0].value, unit)}` : '';
      preview.textContent = `${isWeight ? 'Ostatnia' : `${seriesName}, ostatni pomiar`}: ${formatKg(last.value)} ${unit}${change}`;
    } else {
      preview.textContent = '';
    }

    const width = chart.clientWidth;
    const height = chart.clientHeight;
    if (!width || !height) return; // zakładka ukryta

    if (!data.length) {
      const text = entries.length ? 'Brak pomiarów w tym okresie. Wybierz dłuższy.' : 'Dodaj pierwszy pomiar, a pojawi się tu wykres.';
      chart.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="${text}"><text class="chart-empty" x="${width / 2}" y="${height / 2}" text-anchor="middle">${text}</text></svg>`;
      return;
    }

    const left = 40;
    const right = 50;
    const top = 14;
    const bottom = 24;
    const values = data.map(d => d.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    // Okrągła podziałka, najwyżej 5 odstępów.
    const step = [0.5, 1, 2, 5, 10, 20, 50].find(s => Math.ceil(high / s) - Math.floor(low / s) <= 5) || 100;
    let min = Math.floor(low / step) * step;
    let max = Math.ceil(high / step) * step;
    if (min === max) {
      min -= step;
      max += step;
    }

    // Oś pozioma to czas: przerwa między pomiarami jest widoczna jako przerwa.
    const times = data.map(d => parseDay(d.date).getTime());
    const firstTime = times[0];
    const span = times[times.length - 1] - firstTime;
    const plotWidth = width - left - right;
    const x = time => span ? left + (time - firstTime) / span * plotWidth : left + plotWidth / 2;
    const y = value => top + (max - value) / (max - min) * (height - top - bottom);
    const points = data.map((d, i) => ({ x: x(times[i]), y: y(d.value), entry: d }));
    this.chartPoints = points;

    let grid = '';
    for (let value = min; value <= max + step / 2; value += step) {
      grid += `<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" stroke="rgba(142,203,255,0.14)" /><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${formatKg(value)}</text>`;
    }

    const days = Math.round(span / 86400000);
    const labelCount = span ? Math.min(days, Math.max(1, Math.floor(plotWidth / 90)), 6) : 0;
    const labelFormat = days > 330 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' };
    let labels = '';
    for (let i = 0; i <= labelCount; i++) {
      const time = labelCount ? firstTime + span * i / labelCount : firstTime;
      labels += `<text x="${x(time)}" y="${height - 6}" text-anchor="middle">${new Date(time).toLocaleDateString('pl-PL', labelFormat)}</text>`;
    }

    const startTime = this.startDate() ? parseDay(this.startDate()).getTime() : null;
    const startX = startTime !== null && startTime >= firstTime && startTime <= firstTime + span ? x(startTime) : null;
    const startLine = startX === null ? '' : `<g id="chart-start"><title>Pomiar początkowy: ${this.formatDate(this.startDate())}</title><line x1="${startX}" x2="${startX}" y1="${top}" y2="${height - bottom}" stroke="#ff9ee5" stroke-width="1.5" stroke-dasharray="4 4" /><text x="${startX + 4}" y="${height - bottom - 5}">🏁</text></g>`;

    const last = points[points.length - 1];
    const dots = points.length <= 60 ? points : [last];
    chart.innerHTML = `
      <svg width="${width}" height="${height}" role="img" aria-label="Wykres: ${seriesName}, pomiarów: ${data.length}. Wszystkie wartości są na liście w zakładce ${isWeight ? 'Waga' : 'Obwody'}.">
        ${grid}${labels}${startLine}
        <polyline points="${points.map(p => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#52e5d1" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        ${dots.map(p => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#52e5d1" stroke="#070c16" stroke-width="2" />`).join('')}
        <circle id="chart-marker" r="6" fill="#f4fbff" stroke="#070c16" stroke-width="2" visibility="hidden" />
        <text class="chart-end-label" x="${last.x + 10}" y="${last.y + 4}">${formatKg(last.entry.value)}</text>
      </svg>`;
  },

  // Pokazuje pomiar najbliższy kursorowi lub palcowi.
  showChartPoint(event) {
    if (!this.chartPoints?.length) return;
    const chart = document.getElementById('weight-chart');
    const pointerX = event.clientX - chart.getBoundingClientRect().left;
    const point = this.chartPoints.reduce((best, p) => Math.abs(p.x - pointerX) <= Math.abs(best.x - pointerX) ? p : best);
    const marker = document.getElementById('chart-marker');
    marker.setAttribute('cx', point.x);
    marker.setAttribute('cy', point.y);
    marker.setAttribute('visibility', 'visible');
    const tooltip = document.getElementById('chart-tooltip');
    tooltip.textContent = `${this.formatDate(point.entry.date)}: ${formatKg(point.entry.value)} ${seriesUnit(this.chartSeries)}`;
    tooltip.hidden = false;
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = `${chart.offsetLeft + Math.min(Math.max(point.x, half), chart.clientWidth - half)}px`;
    tooltip.style.top = `${chart.offsetTop + point.y}px`;
  },

  hideChartPoint() {
    document.getElementById('chart-tooltip').hidden = true;
    document.getElementById('chart-marker')?.setAttribute('visibility', 'hidden');
  },

  updateChartRange(range) {
    this.currentChartRange = range;
    document.querySelectorAll('.chart-filter-btn').forEach(btn => {
      btn.classList.remove('is-active');
    });
    document.querySelector(`.chart-filter-btn[data-weight-range="${range}"]`).classList.add('is-active');
    this.drawChart();
  },

  // Przypomnienie o wysłaniu pomiarów co dwa tygodnie, gdy od ostatniej wysyłki jest co wysłać.
  renderReminder() {
    const dates = [...this.weights, ...this.circumferences].map(item => item.date).sort();
    const sent = readProfile()?.sentDate;
    const since = sent || this.startDate() || dates[0];
    const days = since ? daysBetween(since, dayKey(new Date())) : 0;
    const due = days >= SEND_EVERY_DAYS && dates[dates.length - 1] > since;
    document.getElementById('send-reminder').hidden = !due;
    document.getElementById('send-reminder-text').textContent = !due ? '' : sent
      ? `Czas wysłać pomiary dietetykowi. Ostatnio: ${this.formatDate(sent)}.`
      : 'Czas wysłać pomiary dietetykowi.';
  },

  markSent() {
    saveProfile(cleanProfile({ ...readProfile(), sentDate: dayKey(new Date()) }));
    this.renderReminder();
    this.showMessage('Zapisano wysyłkę. Następne przypomnienie za 2 tygodnie.', 'success');
  },

  renderComment() {
    const element = document.getElementById('progress-comment');
    element.textContent = progressComment({
      weights: this.sinceStart(this.weights),
      circumferences: this.sinceStart(this.circumferences),
      notes: this.notes,
      profile: readProfile()
    });
    element.hidden = !element.textContent;
  },

  render() {
    this.renderProfile();
    this.renderComment();
    this.renderReminder();
    this.renderWeights();
    this.renderCircumferences();
    this.renderTrainings();
    this.renderNotes();
  },

  // Pomiary z tygodnia, w którym leży podana data.
  entriesInWeek(list, date) {
    const week = weekOf(date);
    return byDate(list).filter(item => item.date >= week.start && item.date <= week.end);
  },

  renderWeekStatus(elementId, list) {
    const today = dayKey(new Date());
    const last = this.entriesInWeek(list, today).pop();
    const element = document.getElementById(elementId);
    element.classList.toggle('is-done', Boolean(last));
    element.textContent = last
      ? `✓ Pomiar z tego tygodnia (tydzień ${weekOf(today).week}) jest zapisany: ${this.formatDate(last.date)}.`
      : `W tym tygodniu (tydzień ${weekOf(today).week}) nie ma jeszcze pomiaru.`;
  },

  // Pytanie, gdy wartość wygląda na pomyłkę (np. 97 zamiast 79). values: [{ label, value, unit, entries }].
  confirmPlausible(date, values) {
    const doubts = values.map(({ label, value, unit, entries }) => {
      const nearest = suspiciousChange(entries.filter(entry => entry.id !== this.editedId), date, value, unit);
      return nearest && `${label}: ${formatKg(value)} ${unit}, a ${this.formatDate(nearest.date)} było ${formatKg(nearest.value)} ${unit}`;
    }).filter(Boolean);
    return !doubts.length || confirm(`Duża różnica, sprawdź, czy to nie pomyłka:\n\n${doubts.join('\n')}\n\nZapisać mimo to?`);
  },

  // Pomiar robi się raz w tygodniu. Kolejny jest możliwy, ale nigdy nie zastępuje poprzedniego.
  confirmSameWeek(list, date, describe) {
    const edited = list.find(item => item.id === this.editedId);
    if (edited && weekOf(edited.date).start === weekOf(date).start) return true;
    const existing = this.entriesInWeek(list.filter(item => item !== edited), date).pop();
    return !existing || confirm(`W tygodniu ${weekOf(date).week} jest już pomiar: ${this.formatDate(existing.date)}${describe(existing)}.\n\nZapisać kolejny? Poprzedni zostanie w historii.`);
  },

  // Otwiera okno: pusty formularz albo wpis do poprawy.
  openEntryDialog(kind, entry, titles) {
    this.editedId = entry?.id || null;
    document.getElementById(`${kind}-form`).reset();
    this.setTodayDate([kind]);
    document.getElementById(`${kind}-dialog-title`).textContent = entry ? titles[1] : titles[0];
    document.querySelector(`#${kind}-form button[value="next"]`)?.classList.toggle('hidden', Boolean(entry));
    Object.entries(entry || {}).forEach(([field, value]) => {
      const input = document.getElementById(`${kind}-${field}`);
      if (input) input.value = value ?? '';
    });
    const feedback = document.getElementById(`${kind}-dialog-feedback`);
    if (feedback) feedback.textContent = '';
    document.getElementById(`${kind}-dialog`).classList.add('open');
  },

  // Dopisuje nowy wpis albo zmienia poprawiany (pola spoza formularza zostają).
  storeEntry(list, entry) {
    const index = list.findIndex(item => item.id === this.editedId);
    if (index >= 0) list[index] = { ...list[index], ...entry, id: this.editedId };
    else list.push(entry);
    this.editedId = null;
  },

  // Dzień pomiaru początkowego albo null: wtedy liczy się od najstarszego.
  startDate() {
    return readProfile()?.startDate || null;
  },

  sinceStart(list) {
    const start = this.startDate();
    return byDate(list).filter(item => !start || item.date >= start);
  },

  sinceText() {
    return this.startDate() ? 'od pomiaru początkowego' : 'od pierwszego pomiaru';
  },

  toggleStart(date) {
    const { startDate, ...profile } = readProfile() || {};
    const chosen = startDate !== date;
    saveProfile(cleanProfile(chosen ? { ...profile, startDate: date } : profile));
    this.refresh();
    this.showMessage(chosen
      ? `Pomiar początkowy: ${this.formatDate(date)}. Od tego dnia liczą się zmiany i tabela dla dietetyka.`
      : 'Bez wybranego początku zmiany liczą się od najstarszego pomiaru.', 'success');
  },

  renderEntry(id, kind, content, date) {
    const isStart = date && date === this.startDate();
    return `
      <div class="measurement-item">
        <div class="measurement-info">${content}${isStart ? '<div class="measurement-meta">🏁 pomiar początkowy</div>' : ''}</div>
        <div class="measurement-actions">
          ${date ? `<button type="button" data-click="app.toggleStart('${date}')" title="Od tego pomiaru liczyć zmiany">${isStart ? 'cofnij początek' : 'początek'}</button>` : ''}
          <button type="button" data-click="app.${kind === 'Note' ? 'editNote' : `show${kind}Dialog`}('${id}')">popraw</button>
          <button type="button" data-click="app.delete${kind}('${id}')">usuń</button>
        </div>
      </div>
    `;
  },

  formatWeekAndDate(date) {
    return `Tydzień ${weekOf(date).week} · ${this.formatDate(date)}`;
  },

  renderWeights() {
    this.renderWeekStatus('weight-week-status', this.weights);
    const sorted = byDate(this.weights);
    document.getElementById('weight-list').innerHTML = sorted.map((w, i) => this.renderEntry(w.id, 'Weight', `
      <div class="measurement-date">${this.formatWeekAndDate(w.date)}</div>
      <div class="measurement-value">${formatKg(w.value)} kg${i ? ` (${formatChange(w.value - sorted[i - 1].value)})` : ''}</div>
      ${w.note ? `<div class="measurement-meta">${this.escapeHtml(w.note)}</div>` : ''}
    `, w.date)).reverse().join('');
  },

  renderCircumferences() {
    this.renderWeekStatus('circumference-week-status', this.circumferences);
    const sorted = byDate(this.circumferences);
    const previous = {}; // ostatnia znana wartość każdego obwodu, bo nie każdy pomiar ma wszystkie
    document.getElementById('circumference-list').innerHTML = sorted.map(c => {
      const values = Object.entries(CIRCUMFERENCE_LABELS).filter(([field]) => c[field]).map(([field, label]) => {
        const difference = previous[field] ? formatDifference(c[field] - previous[field]) : '';
        previous[field] = c[field];
        return `${label}: ${formatKg(c[field])} cm${difference ? ` (${difference})` : ''}`;
      });
      return this.renderEntry(c.id, 'Circumference', `
        <div class="measurement-date">${this.formatWeekAndDate(c.date)}</div>
        <div class="measurement-value measurement-text">${values.join(' • ')}</div>
      `, c.date);
    }).reverse().join('');
    this.renderCircumferenceMetrics(this.sinceStart(this.circumferences));
  },

  // Najpierw łączny ubytek lub przyrost, potem kafelek dla każdego mierzonego obwodu.
  renderCircumferenceMetrics(sorted) {
    const latest = sorted[sorted.length - 1];
    const total = sorted.length > 1 ? circumferenceDifference(latest, sorted[0]) : null;
    const recent = sorted.length > 2 ? circumferenceDifference(latest, sorted[sorted.length - 2]) : null;
    const summary = total === null ? '' : `
        <div class="metric-tile">
          <span class="metric-label">${isNoise(total, CM_TOTAL_ERROR) ? 'Zmiana centymetrów' : lossTitle(total, 'centymetrów')}</span>
          <span class="metric-value">${isNoise(total, CM_TOTAL_ERROR) ? formatChange(total, 'cm') : `${formatKg(Math.abs(total))} cm`}</span>
          <span class="metric-sub">wszystkie obwody razem, ${this.sinceText()}${isNoise(total, CM_TOTAL_ERROR) ? ' (w granicy błędu taśmy)' : ''}</span>
          ${recent === null ? '' : `<span class="metric-sub">ostatnio: ${describeCm(recent, CM_TOTAL_ERROR)}</span>`}
        </div>
      `;
    document.getElementById('circumference-metrics').innerHTML = summary + Object.entries(CIRCUMFERENCE_LABELS).map(([field, label]) => {
      const entries = sorted.filter(c => c[field]);
      if (!entries.length) return '';
      const first = entries[0];
      const last = entries[entries.length - 1];
      return `
        <div class="metric-tile">
          <span class="metric-label">${label}</span>
          <span class="metric-value">${formatKg(last[field])} cm</span>
          <span class="metric-sub">${entries.length > 1 ? `${describeCm(last[field] - first[field], CM_ERROR)} ${this.sinceText()}` : 'jeden pomiar'}</span>
        </div>
      `;
    }).join('');
  },

  // Liczba treningów w tym i poprzednim tygodniu oraz średnia z czterech tygodni.
  renderTrainingMetrics() {
    const monday = weekOf(dayKey(new Date())).start;
    const weekStart = back => {
      const date = parseDay(monday);
      date.setDate(date.getDate() - 7 * back);
      return dayKey(date);
    };
    const inWeek = back => this.entriesInWeek(this.trainings, weekStart(back));
    const kinds = list => Object.entries(TRAINING_LABELS)
      .map(([type, label]) => [list.filter(t => (Object.hasOwn(TRAINING_LABELS, t.type) ? t.type : 'other') === type).length, label])
      .filter(([count]) => count).map(([count, label]) => `${count} × ${label}`).join(', ');
    const month = [0, 1, 2, 3].flatMap(inWeek);
    const tile = (label, list, text) => `
      <div class="metric-tile">
        <span class="metric-label">${label}</span>
        <span class="metric-value">${list.length}</span>
        <span class="metric-sub">${text}</span>
      </div>`;
    document.getElementById('training-metrics').innerHTML = !this.trainings.length ? '' :
      tile('Ten tydzień', inWeek(0), kinds(inWeek(0)) || 'jeszcze bez treningu')
      + tile('Poprzedni tydzień', inWeek(1), kinds(inWeek(1)) || 'bez treningu')
      + tile('Ostatnie 4 tygodnie', month, `średnio ${formatKg(month.length / 4)} na tydzień`);
  },

  renderTrainings() {
    this.renderTrainingMetrics();
    const list = document.getElementById('training-list');
    const sorted = [...this.trainings].sort((a, b) => new Date(b.date) - new Date(a.date));

    const typeIcons = { cardio: '🏃', strength: '💪', interval: '⏱️', flexibility: '🧘', sport: '⚽', other: '✨' };

    list.innerHTML = sorted.map(t => this.renderEntry(t.id, 'Training', `
      <div class="measurement-date">${this.formatDate(t.date)}</div>
      <div class="measurement-value">${typeIcons[t.type] || '•'} ${this.escapeHtml(t.description)}</div>
      ${INTENSITY_LABELS[t.intensity] ? `<div class="measurement-meta">intensywność ${INTENSITY_LABELS[t.intensity]}</div>` : ''}
    `)).join('');
  },

  renderNotes() {
    const list = document.getElementById('notes-list');
    const sorted = [...this.notes].sort((a, b) => new Date(b.date) - new Date(a.date));

    list.innerHTML = sorted.map(n => this.renderEntry(n.id, 'Note', `
      <div class="measurement-date">${this.formatDate(n.date)}</div>
      ${n.text ? `<div class="measurement-value measurement-text">${this.escapeHtml(n.text)}</div>` : ''}
      ${n.tags?.length ? `<div class="measurement-meta">${n.tags.map(tag => NOTE_TAGS[tag]).filter(Boolean).join(', ')}</div>` : ''}
    `)).join('');
  },

  switchTab(tab) {
    this.currentTab = tab;
    document.querySelectorAll('.tab-content').forEach(e => e.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(e => e.classList.remove('active'));
    document.getElementById(tab + '-tab').classList.add('active');
    document.querySelector(`[data-click="app.switchTab('${tab}')"]`).classList.add('active');
    if (tab === 'weight') {
      this.drawChart();
    }
  },

  renderProfile() {
    const profile = readProfile();
    const parts = [
      profile?.birthDate && `Wiek: ${describeAge(profile.birthDate)}`,
      profile?.height && `Wzrost: ${formatKg(profile.height)} cm`,
      profile?.goal && `Cel: ${GOALS[profile.goal]}`
    ].filter(Boolean);
    document.getElementById('profile-info').textContent = parts.join(' · ') || 'Wiek, wzrost i cel: nie podano';
    document.getElementById('profile-edit').textContent = parts.length ? 'Zmień' : 'Dodaj';
  },

  showProfileDialog() {
    const profile = readProfile();
    const birth = document.getElementById('profile-birth');
    birth.max = dayKey(new Date());
    birth.value = profile?.birthDate || '';
    document.getElementById('profile-height').value = profile?.height || '';
    document.getElementById('profile-goal').value = profile?.goal || '';
    document.getElementById('profile-dialog').classList.add('open');
  },

  saveProfile(event) {
    event.preventDefault();
    const field = name => document.getElementById(`profile-${name}`).value;
    saveProfile(cleanProfile({ ...readProfile(), birthDate: field('birth'), height: field('height'), goal: field('goal') }));
    this.refresh();
    this.closeDialog('profile-dialog');
    this.showMessage('Zapisano', 'success');
  },

  showWeightDialog(id) {
    this.openEntryDialog('weight', this.weights.find(w => w.id === id), ['Nowy pomiar wagi', 'Popraw pomiar wagi']);
  },

  saveWeight(event) {
    event.preventDefault();

    const weight = {
      id: this.newId('w'),
      date: document.getElementById('weight-date').value,
      value: parseFloat(document.getElementById('weight-value').value),
      note: document.getElementById('weight-note').value
    };

    if (!this.confirmPlausible(weight.date, [{ label: 'Waga', value: weight.value, unit: 'kg', entries: this.weights }])) return;
    if (!this.confirmSameWeek(this.weights, weight.date, w => `, ${formatKg(w.value)} kg`)) return;
    this.storeEntry(this.weights, weight);
    if (!this.getFilteredEntries(this.weights).some(w => w.date === weight.date)) this.updateChartRange('all');
    this.saveData();
    this.refresh();
    this.finishMeasurement('weight', weight.date, 'Pomiar zapisany');
  },

  deleteWeight(id) {
    if (confirm('Usunąć pomiar?')) {
      this.weights = this.weights.filter(w => w.id !== id);
      this.saveData();
      this.refresh();
    }
  },

  // Drugie i trzecie pole przy każdym obwodzie, widoczne po zaznaczeniu „Mierzę dwa razy”.
  addExtraReadings() {
    Object.entries(CIRCUMFERENCE_LABELS).forEach(([field, label]) => {
      const first = document.getElementById(`circumference-${field}`);
      const row = document.createElement('div');
      row.className = 'reading-row';
      first.before(row);
      row.append(first);
      [2, 3].forEach(number => {
        const input = first.cloneNode();
        input.id = `${first.id}-${number}`;
        input.className = 'extra-reading';
        input.placeholder = `${number}. raz`;
        input.setAttribute('aria-label', `${label}, ${number}. pomiar`);
        row.append(input);
      });
      row.addEventListener('change', () => this.updateThirdReading(field));
    });
    document.getElementById('circumference-double').addEventListener('change', event => {
      localStorage.setItem(DOUBLE_READING_KEY, event.target.checked ? '1' : '0');
      this.showReadingMode();
    });
  },

  showReadingMode() {
    const double = localStorage.getItem(DOUBLE_READING_KEY) === '1';
    document.getElementById('circumference-double').checked = double;
    document.getElementById('circumference-grid').classList.toggle('is-double', double);
    Object.keys(CIRCUMFERENCE_LABELS).forEach(field => this.updateThirdReading(field));
  },

  readings(field) {
    const ids = ['', ...(document.getElementById('circumference-double').checked ? ['-2', '-3'] : [])];
    return ids.map(end => parseFloat(document.getElementById(`circumference-${field}${end}`).value) || 0);
  },

  // Trzecie pole pojawia się dopiero, gdy dwa pierwsze odczyty za bardzo się różnią.
  updateThirdReading(field) {
    const third = document.getElementById(`circumference-${field}-3`);
    const needed = combineReadings(this.readings(field).slice(0, 2)) === null;
    third.hidden = !needed;
    if (!needed) third.value = '';
    return third;
  },

  showCircumferenceDialog(id) {
    this.openEntryDialog('circumference', this.circumferences.find(c => c.id === id), ['Pomiary obwodów', 'Popraw pomiar obwodów']);
    this.showReadingMode();
  },

  saveCircumference(event) {
    event.preventDefault();

    const unclear = Object.keys(CIRCUMFERENCE_LABELS).filter(field => {
      this.updateThirdReading(field);
      return combineReadings(this.readings(field)) === null;
    });
    if (unclear.length) {
      document.getElementById('circumference-dialog-feedback').textContent = `Odczyty różnią się o ponad ${READING_LIMIT} cm: ${unclear.map(field => CIRCUMFERENCE_LABELS[field]).join(', ')}. Zmierz trzeci raz.`;
      document.getElementById(`circumference-${unclear[0]}-3`).focus();
      return;
    }

    const circ = {
      id: this.newId('c'),
      date: document.getElementById('circumference-date').value,
      ...Object.fromEntries(Object.keys(CIRCUMFERENCE_LABELS).map(field => [field, combineReadings(this.readings(field)) || null]))
    };

    const edited = this.circumferences.find(c => c.id === this.editedId);
    if (!Object.keys(CIRCUMFERENCE_LABELS).some(field => ({ ...edited, ...circ })[field])) {
      this.closeDialog('circumference-dialog');
      this.showMessage('Nie zapisano: wszystkie pola były puste', 'error');
      return;
    }
    if (!this.confirmPlausible(circ.date, Object.entries(CIRCUMFERENCE_LABELS).filter(([field]) => circ[field]).map(([field, label]) => ({ label, value: circ[field], unit: 'cm', entries: this.seriesEntries(field) })))) return;
    if (!this.confirmSameWeek(this.circumferences, circ.date, () => '')) return;
    this.storeEntry(this.circumferences, circ);
    this.saveData();
    this.render();
    this.finishMeasurement('circumference', circ.date, 'Pomiary zapisane');
  },

  deleteCircumference(id) {
    if (confirm('Usunąć pomiar?')) {
      this.circumferences = this.circumferences.filter(c => c.id !== id);
      this.saveData();
      this.render();
    }
  },

  showTrainingDialog(id) {
    this.openEntryDialog('training', this.trainings.find(t => t.id === id), ['Dodaj trening', 'Popraw trening']);
  },

  saveTraining(event) {
    event.preventDefault();

    const training = {
      id: this.newId('t'),
      date: document.getElementById('training-date').value,
      type: document.getElementById('training-type').value,
      description: document.getElementById('training-description').value,
      intensity: document.getElementById('training-intensity').value
    };

    this.storeEntry(this.trainings, training);
    this.saveData();
    this.render();
    this.closeDialog('training-dialog');
    this.showMessage('Trening zapisany', 'success');
  },

  deleteTraining(id) {
    if (confirm('Usunąć trening?')) {
      this.trainings = this.trainings.filter(t => t.id !== id);
      this.saveData();
      this.render();
    }
  },

  noteTagInputs() {
    return [...document.querySelectorAll('#note-tags input')];
  },

  editNote(id) {
    const note = this.notes.find(n => n.id === id);
    const text = document.getElementById('note-text');
    if (!note || (text.value.trim() && !this.editedNoteId && !confirm('W polu jest niezapisana notatka. Porzucić ją?'))) return;
    this.editedNoteId = id;
    document.getElementById('note-date').value = note.date;
    text.value = note.text;
    this.noteTagInputs().forEach(input => { input.checked = Boolean(note.tags?.includes(input.value)); });
    document.getElementById('note-save').textContent = 'Zapisz zmiany';
    document.getElementById('note-cancel').classList.remove('hidden');
    text.focus();
  },

  resetNoteForm() {
    this.editedNoteId = null;
    this.setTodayDate(['note']);
    document.getElementById('note-text').value = '';
    this.noteTagInputs().forEach(input => { input.checked = false; });
    document.getElementById('note-save').textContent = 'Zapisz notatkę';
    document.getElementById('note-cancel').classList.add('hidden');
  },

  saveNote() {
    const date = document.getElementById('note-date').value;
    const text = document.getElementById('note-text').value.trim();

    const tags = this.noteTagInputs().filter(input => input.checked).map(input => input.value);

    if (!text && !tags.length) {
      this.showMessage('Wpisz notatkę albo coś zaznacz', 'error');
      return;
    }

    const edited = this.notes.find(n => n.id === this.editedNoteId);
    const existing = this.notes.find(n => n.date === date && n !== edited);
    if (existing && !confirm(`Na dzień ${this.formatDate(date)} masz już notatkę:\n\n„${[existing.text, ...(existing.tags || []).map(tag => NOTE_TAGS[tag])].filter(Boolean).join(', ')}”\n\nZastąpić ją nową?`)) return;
    if (edited) {
      this.notes = this.notes.filter(n => n !== existing);
      Object.assign(edited, { date, text, tags });
    } else if (existing) {
      Object.assign(existing, { text, tags });
    } else {
      this.notes.push({
        id: this.newId('n'),
        date,
        text,
        tags
      });
    }

    this.saveData();
    this.render();
    this.resetNoteForm();
    this.showMessage('Notatka zapisana', 'success');
  },

  deleteNote(id) {
    if (confirm('Usunąć notatkę?')) {
      this.notes = this.notes.filter(n => n.id !== id);
      if (this.editedNoteId === id) this.resetNoteForm();
      this.saveData();
      this.render();
    }
  },

  updateMetrics() {
    if (this.weights.length === 0) {
      document.getElementById('last-weight').textContent = '--';
      document.getElementById('last-weight-date').textContent = '--';
      document.getElementById('weight-change').textContent = '--';
      document.getElementById('min-weight').textContent = '--';
      document.getElementById('min-weight-date').textContent = '--';
      document.getElementById('total-change').textContent = '--';
      document.getElementById('total-change-label').textContent = 'Zmiana wagi';
      document.getElementById('measurement-count').textContent = '0';
      document.getElementById('measurement-span').textContent = '--';
      return;
    }

    const sorted = byDate(this.weights);
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    const counted = this.sinceStart(this.weights);
    const total = counted.length > 1 ? last.value - counted[0].value : null;
    const previous = sorted[sorted.length - 2];
    const goal = readProfile()?.goal;
    const min = sorted.reduce((a, b) => a.value < b.value ? a : b);

    document.getElementById('last-weight').textContent = `${formatKg(last.value)} kg`;
    document.getElementById('last-weight-date').textContent = this.formatDate(last.date);

    const changeEl = document.getElementById('weight-change');
    changeEl.textContent = previous ? `${describeLoss(last.value - previous.value, 'kg')} od poprzedniego` : '';
    changeEl.className = 'metric-change' + (previous && ((goal === 'loss' && last.value > previous.value) || (goal === 'gain' && last.value < previous.value)) ? ' negative' : '');

    document.getElementById('min-weight').textContent = `${formatKg(min.value)} kg`;
    document.getElementById('min-weight-date').textContent = this.formatDate(min.date);

    document.getElementById('total-change-label').textContent = total === null ? 'Zmiana wagi' : lossTitle(total, 'wagi');
    document.getElementById('total-change').textContent = total === null ? '--' : `${formatKg(Math.abs(total))} kg`;
    document.getElementById('total-change-since').textContent = this.sinceText();
    document.getElementById('measurement-count').textContent = this.weights.length;
    document.getElementById('measurement-span').textContent = `od ${this.formatDate(first.date)}`;
  },

  // Zwykły przycisk, a nie drugi submit: Enter w formularzu ma tylko zapisać i zamknąć okno.
  submitAndContinue(formId) {
    this.keepDialogOpen = true;
    document.getElementById(formId).requestSubmit();
    this.keepDialogOpen = false;
  },

  // Po „Zapisz i dodaj kolejny” okno zostaje otwarte z pustym formularzem, wygodne przy starszych pomiarach.
  finishMeasurement(kind, date, message) {
    if (this.keepDialogOpen) {
      document.getElementById(`${kind}-form`).reset();
      if (kind === 'circumference') this.showReadingMode();
      document.getElementById(`${kind}-dialog-feedback`).textContent = `✓ Zapisano: ${this.formatDate(date)}. Podaj kolejną datę.`;
      document.getElementById(`${kind}-date`).focus();
      return;
    }
    this.closeDialog(`${kind}-dialog`);
    this.showMessage(message, 'success');
  },

  closeDialog(id) {
    document.getElementById(id).classList.remove('open');
  },

  showMessage(text, type = 'info') {
    const msg = document.getElementById('message');
    msg.textContent = text;
    msg.className = `message ${type}`;
    msg.classList.remove('hidden');
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => msg.classList.add('hidden'), 5000);
  },

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },

  formatDate(dateStr) {
    return parseDay(dateStr).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  },

  async exportData() {
    const data = {
      weights: this.weights,
      circumferences: this.circumferences,
      trainings: this.trainings,
      notes: this.notes,
      summaries: this.summaries,
      profile: readProfile(),
      exportDate: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    this.showMessage((await saveFile(blob, `pomiary-backup-${dayKey(new Date())}.json`)).text, 'success');
  },

  showDietitianDialog() {
    document.getElementById('dietitian-form').reset();
    document.getElementById('dietitian-message').classList.add('hidden');
    const start = document.getElementById('dietitian-start');
    document.getElementById('dietitian-email').classList.toggle('primary', isPhoneOrTablet(navigator));
    start.max = dayKey(new Date());
    start.value = this.startDate() || dietFirstDay(this.circumferences, this.weights);
    document.getElementById('dietitian-goal').value = (GOALS[readProfile()?.goal] || '').toUpperCase();
    this.allReportWeeks = false;
    this.renderReportWeeks();
    document.getElementById('dietitian-dialog').classList.add('open');
  },

  // Tygodnie z tabeli dietetyka (pierwszy to tydzień po pomiarze początkowym), od najnowszego.
  reportWeeks() {
    const from = document.getElementById('dietitian-start').value;
    const weeks = [];
    if (!isDay(from)) return weeks;
    const first = dietAddDays(weekOf(from).start, 7);
    for (let day = weekOf(dayKey(new Date())).start; day >= first; day = dietAddDays(day, -7)) weeks.push(day);
    return weeks;
  },

  renderReportWeeks() {
    const weeks = this.reportWeeks();
    const shown = this.allReportWeeks ? weeks : weeks.slice(0, REPORT_WEEKS);
    const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    document.getElementById('dietitian-weeks').innerHTML = shown.map((week, index) => {
      const saved = this.summaries.find(item => item.date === week);
      const current = week === weekOf(dayKey(new Date())).start;
      const input = (type, field, value, label) => `<input type="number" inputmode="numeric" min="0" max="${REPORT_LIMITS[field]}" step="1" data-type="${type}" data-field="${field}" value="${value || ''}" aria-label="${TRAINING_LABELS[type]}, ${label}" />`;
      return `
        <details data-week="${week}" ${saved ? '' : 'open'}>
          <summary>${short(week)}–${short(dietAddDays(week, 6))}${current ? ' (ten tydzień)' : ''}<span class="report-state">${saved ? '✓ uzupełniony' : ''}</span></summary>
          <div class="report-week">
            <span></span><span>ile razy</span><span>razem minut</span>
            ${REPORT_TRAININGS.map(type => {
              const { count, minutes } = weekTraining(type, week, this.trainings, this.summaries);
              return `<span>${TRAINING_LABELS[type]}</span>${input(type, 'count', count, 'ile razy')}${input(type, 'minutes', minutes, 'razem minut')}`;
            }).join('')}
          </div>
        </details>`;
    }).join('') || '<p class="field-hint">Pierwszy tydzień w tabeli zaczyna się w poniedziałek po pomiarze początkowym.</p>';
    const more = document.getElementById('dietitian-more-weeks');
    more.hidden = weeks.length <= REPORT_WEEKS || this.allReportWeeks;
    more.textContent = `Pokaż wcześniejsze tygodnie (${weeks.length - REPORT_WEEKS})`;
  },

  showAllReportWeeks() {
    this.allReportWeeks = true;
    this.renderReportWeeks();
  },

  // Zapisuje się od razu po zmianie pola. Treningów dodanych ręcznie nie da się tu odjąć.
  saveReportWeek(element) {
    if (!element) return;
    const week = element.dataset.week;
    const added = type => weekTraining(type, week, this.trainings, []).count;
    const fields = {};
    element.querySelectorAll('input').forEach(input => {
      const { type, field } = input.dataset;
      fields[type] ||= {};
      if (field === 'count' && input.validity.valid && Number(input.value) < added(type)) input.value = added(type);
      fields[type][field] = input.validity.valid ? Number(input.value) : 0;
    });
    // Sama liczba wynikająca z wpisów ręcznych nie wymaga zapisu.
    const typed = REPORT_TRAININGS.some(type => fields[type].minutes || fields[type].count > added(type));
    const entry = typed ? MEASUREMENT_CLEANERS.summaries({ date: week, ...fields }) : null;
    this.summaries = this.summaries.filter(item => item.date !== week);
    // Stały identyfikator: ten sam tydzień na dwóch urządzeniach to jeden wpis.
    if (entry) this.summaries.push({ id: `s_${week.replace(/-/g, '')}`, date: week, ...entry });
    this.saveData();
    element.querySelector('.report-state').textContent = entry ? '✓ uzupełniony' : '';
  },

  // Tabela w układzie arkusza dietetyka. Imię i nazwisko nie są nigdzie zapisywane.
  dietitianSheet() {
    const field = name => document.getElementById(`dietitian-${name}`).value.trim();
    return buildDietitianSheet({
      circumferences: this.circumferences,
      weights: this.weights,
      trainings: this.trainings,
      notes: this.notes,
      summaries: this.summaries,
      profile: readProfile(),
      person: { firstName: field('first'), lastName: field('last'), goal: field('goal') },
      start: field('start')
    });
  },

  dietitianFile() {
    return new File([buildDietitianXlsx(this.dietitianSheet())], `monitorowanie-postepow-${dayKey(new Date())}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  },

  async saveDietitianExcel(event) {
    event.preventDefault();
    if (isPhoneOrTablet(navigator)) return this.emailDietitian(); // Enter w formularzu
    const file = this.dietitianFile();
    this.closeDialog('dietitian-dialog');
    this.showMessage((await saveFile(file, file.name)).text, 'success');
  },

  // Telefon i iPad: plik idzie prosto do wybranej aplikacji (np. Mail) i nie zapisuje się na urządzeniu.
  // Komputer: strona nie może sama dodać załącznika, więc zapisuje plik i otwiera gotową wiadomość.
  async emailDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const file = this.dietitianFile();
    const name = ['first', 'last'].map(field => document.getElementById(`dietitian-${field}`).value.trim()).filter(Boolean).join(' ');
    const message = document.getElementById('dietitian-add-message').checked ? document.getElementById('dietitian-message').value.trim() : '';
    const title = `Pomiary${name ? ` – ${name}` : ''}`;
    const text = `Dzień dobry,\n\nw załączniku przesyłam moje pomiary.${message ? `\n\n${message}` : ''}${name ? `\n\n${name}` : ''}`;
    if (isPhoneOrTablet(navigator)) {
      try {
        await navigator.share({ files: [file], title, text });
        this.closeDialog('dietitian-dialog');
        this.markSent();
      } catch (error) {
        if (error.name === 'AbortError') return; // zamknięte okno wyboru aplikacji
        this.closeDialog('dietitian-dialog');
        this.showMessage('Nie udało się otworzyć poczty. Wyślij pomiary z komputera.', 'error');
      }
      return;
    }
    this.closeDialog('dietitian-dialog');
    const saved = await saveFile(file, file.name);
    this.showMessage(`${saved.text} Dodaj go jako załącznik do otwartej wiadomości.`, 'success');
    saveProfile(cleanProfile({ ...readProfile(), sentDate: dayKey(new Date()) }));
    this.renderReminder();
    openMailDraft(title, text);
  },

  // PDF robi okno drukowania systemu, na stronie jest wtedy tylko tabela.
  printDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const area = document.getElementById('dietitian-print');
    area.innerHTML = dietitianTableHtml(this.dietitianSheet());
    window.addEventListener('afterprint', () => { area.innerHTML = ''; }, { once: true });
    this.closeDialog('dietitian-dialog');
    window.print();
  },

  importData() {
    document.getElementById('import-file').click();
  },

  handleImport(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!['weights', 'circumferences', 'trainings', 'notes'].some(kind => Array.isArray(data?.[kind]))) {
          this.showMessage('To nie jest kopia Pomiarów. Nic nie zmieniono.', 'error');
          return;
        }
        const added = this.mergeEntries(data);
        if (!readProfile()) saveProfile(cleanProfile(data.profile));
        this.saveData();
        this.refresh();
        this.showMessage(added ? `Dodano brakujące wpisy z kopii: ${added}` : 'Wszystkie wpisy z tej kopii już tu są', 'success');
      } catch (err) {
        this.showMessage('Błąd importu: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
    event.target.value = ''; // ten sam plik można wybrać ponownie
  }
};

// ---------- Synchronizacja (sync.js) ----------

const MEASUREMENTS_FILE = 'pomiary.json';
const MEASUREMENT_KEYS = { weights: WEIGHT_KEY, circumferences: CIRCUMFERENCE_KEY, trainings: TRAINING_KEY, notes: NOTES_KEY, summaries: TRAINING_WEEKS_KEY };
const MEASUREMENT_NAMES = { weights: 'Waga', circumferences: 'Obwody', trainings: 'Trening', notes: 'Notatka', summaries: 'Treningi w tygodniu' };

function cleanMeasurement(kind, item) {
  const fields = item && MEASUREMENT_ID.test(item.id) && isDay(item.date) ? MEASUREMENT_CLEANERS[kind](item) : null;
  return fields && { id: item.id, date: item.date, ...fields };
}

// Wiek, wzrost, cel i pomiar początkowy to w synchronizacji jeden wpis pod stałym kluczem.
const PROFILE_ENTRY = 'profile/p_1';

// { weights: [...], ... } -> { 'weights/w_1': wpis }
function measurementsToMap(data) {
  const map = {};
  Object.keys(MEASUREMENT_KEYS).forEach(kind => (Array.isArray(data?.[kind]) ? data[kind] : []).forEach(item => {
    const clean = cleanMeasurement(kind, item);
    if (clean) map[`${kind}/${clean.id}`] = clean;
  }));
  const profile = cleanProfile(data?.profile);
  if (profile) map[PROFILE_ENTRY] = profile;
  return map;
}

function mapToMeasurements(map) {
  const data = Object.fromEntries(Object.keys(MEASUREMENT_KEYS).map(kind => [kind, []]));
  Object.keys(map).sort().filter(key => key !== PROFILE_ENTRY).forEach(key => data[key.split('/')[0]].push(map[key]));
  return { ...data, profile: map[PROFILE_ENTRY] || null };
}

function readStoredMeasurements() {
  return { ...Object.fromEntries(Object.entries(MEASUREMENT_KEYS).map(([kind, key]) => [kind, JSON.parse(localStorage.getItem(key) || '[]')])), profile: readProfile() };
}

const measurementsSync = {
  kinds: {
    [MEASUREMENTS_FILE]: {
      pack: mapToMeasurements,
      unpack: measurementsToMap,
      hash: syncHash,
      base: map => Object.fromEntries(Object.entries(map).map(([key, item]) => [key, syncHash(item)])),
      isValid: isMap
    }
  },
  read: () => ({ [MEASUREMENTS_FILE]: measurementsToMap(readStoredMeasurements()) }),
  write(data) {
    const stored = readStoredMeasurements();
    const { profile, ...lists } = mapToMeasurements(data[MEASUREMENTS_FILE]);
    saveProfile(profile);
    Object.entries(lists).forEach(([kind, list]) => {
      // Wpisy, których nie da się zsynchronizować, zostają na tym urządzeniu.
      const localOnly = stored[kind].filter(item => !cleanMeasurement(kind, item));
      localStorage.setItem(MEASUREMENT_KEYS[kind], JSON.stringify([...list, ...localOnly]));
    });
  },
  reload() {
    app.loadData();
    app.refresh();
  },
  isBusy: () => Boolean(document.querySelector('.open') || app.editedNoteId),
  watchedKeys: [...Object.values(MEASUREMENT_KEYS), PROFILE_KEY],
  async merge(remote, state) {
    const file = MEASUREMENTS_FILE;
    let choice = null;
    let base = state.files[file]?.base;
    for (;;) {
      const local = this.read();
      base = await checkMassLoss(state, remote, file, local[file], base, 'Brakuje pomiarów', count => `Na tym urządzeniu nie ma ${count} pomiarów i notatek, które są na GitHubie.`, undefined, Object.keys(local[file]).filter(key => key !== PROFILE_ENTRY).length);
      if (base === null) return null;
      if (!remote[file]) return { local, merged: { ...local } };
      const mine = { ...local[file] };
      if (!base) {
        // Pierwsze połączenie: ten sam wpis zapisany pod innym identyfikatorem nie ma się podwoić.
        const content = (key, { id, ...fields }) => `${key.split('/')[0]}${stableJson(fields)}`;
        const known = new Set(Object.entries(remote[file]).filter(([key]) => !mine[key]).map(([key, item]) => content(key, item)));
        Object.entries(mine).forEach(([key, item]) => { if (!remote[file][key] && known.has(content(key, item))) delete mine[key]; });
      }
      const conflicts = [];
      const merged = mergeEntryMaps(base, mine, remote[file], conflicts, choice, {
        hash: syncHash,
        label: (item, key) => key === PROFILE_ENTRY ? 'Wiek, wzrost, cel i pomiar początkowy' : `${MEASUREMENT_NAMES[key.split('/')[0]]}, ${app.formatDate(item.date)}`
      });
      if (!conflicts.length || choice) return { local, merged: { [file]: merged } };
      choice = await askConflicts(conflicts);
    }
  }
};

// Polityka bezpieczeństwa strony blokuje skrypty w HTML, więc przyciski mają zapis data-click="app.metoda('argument')".
function runAppAction(attribute, event) {
  const element = event.target.closest?.(`[${attribute}]`);
  const [, name, argument] = element?.getAttribute(attribute).match(/^app\.(\w+)\((?:'([\w-]*)'|event)?\)$/) || [];
  if (name && typeof app[name] === 'function') app[name](attribute === 'data-submit' ? event : argument);
}

document.addEventListener('click', event => runAppAction('data-click', event));
document.addEventListener('submit', event => runAppAction('data-submit', event));
window.addEventListener('load', () => {
  app.init();
  setupSync(measurementsSync);
});
