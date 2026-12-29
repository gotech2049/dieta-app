// Wspólne dla stron „Pomiary”, „Treningi”, „Dla dietetyka” i „Ustawienia”: dane w przeglądarce, daty, okna z formularzem i synchronizacja.
// Każda strona tworzy potem własny obiekt app: { ...sharedActions, … }.

const WEIGHT_KEY = 'measurements_weight_v1';
const CIRCUMFERENCE_KEY = 'measurements_circumference_v1';
const TRAINING_KEY = 'measurements_training_v1';
const NOTES_KEY = 'measurements_notes_v1';
const TRAINING_WEEKS_KEY = 'measurements_training_weeks_v1'; // sumy tygodnia dla dietetyka: { id, date: poniedziałek, strength: { count, minutes, kind }, … }
const PROFILE_KEY = 'measurements_profile_v1'; // { birthDate, height, goal, calories: dziennie według dietetyka, startDate, sentDate, dietitianEmail }

// Pomiary z dawnego planera. Tylko do odczytu, oryginał zostaje bez zmian.
const LEGACY_WEIGHT_KEY = 'planner-weight-entries';
const LEGACY_CIRCUMFERENCE_KEY = 'planner-circumference-entries';
const LEGACY_IMPORTED_KEY = 'measurements_legacy_imported_v1';

// Kolejność w formularzu, na kafelkach i na liście. Nazwy pól są dawne, żeby starsze pomiary pasowały.
const CIRCUMFERENCE_LABELS = {
  neck: 'Szyja', arms: 'Ramię', chest: 'Klatka piersiowa', waist: 'Talia',
  belly: 'Pas', hips: 'Biodra', thighs: 'Udo', calf: 'Łydka'
};
// Okoliczności tygodnia z formularza dietetyka, zaznaczane w „Samopoczuciu”. Własna, krótka jest w polu other.
const NOTE_TAGS = { nomeasure: 'brak pomiarów', period: 'miesiączka', illness: 'choroba', stress: 'większy stres', sleep: 'problemy ze spaniem', party: 'spotkanie towarzyskie', vacation: 'urlop wypoczynkowy', trip: 'podróż służbowa' };
const SKIP_REASONS = ['vacation', 'trip', 'illness']; // powody do wyboru przy „Brak pomiarów”
const NOTE_OTHER_LENGTH = 40;
// Formularz raportu na czas uzupełniania pomiarów. W sessionStorage: znika po powrocie albo po zamknięciu karty.
const REPORT_DRAFT_KEY = 'dieta_report_draft';
const noteEvents = note => [...Object.keys(NOTE_TAGS).filter(tag => note.tags?.includes(tag)).map(tag => NOTE_TAGS[tag]), ...(note.other ? [note.other] : [])];
const TRAINING_LABELS = { strength: 'siłowy', cardio: 'cardio', interval: 'interwałowy', sport: 'zajęcia zorganizowane', flexibility: 'elastyczność', other: 'inne' };
const trainingType = type => type === 'walk' ? 'other' : type; // dawny osobny typ „spacer” to teraz „Inne”
const REPORT_TRAININGS = ['strength', 'cardio', 'interval', 'sport', 'other']; // typy w tabeli dietetyka
const reportCategory = type => REPORT_TRAININGS.includes(type) ? type : 'other'; // elastyczność to w raporcie „Inne”
const REPORT_LIMITS = { count: 50, minutes: 5000 };
const REPORT_KIND_LENGTH = 80; // jaki to był trening, np. „bieganie, rower”
const DOUBLE_READING_KEY = 'measurements_double_reading_v1'; // „Mierzę dwa razy”, osobno na każdym urządzeniu
const READING_LIMIT = 1; // cm: przy większej różnicy potrzebny jest trzeci pomiar
const CHART_SERIES = { weight: 'Waga', ...CIRCUMFERENCE_LABELS };
const seriesUnit = series => series === 'weight' ? 'kg' : 'cm';
// Okresy do wyboru: te same nazwy w Pomiarach i w Treningach.
const PERIODS = { month: 'Miesiąc', quarter: '3 miesiące', year: 'Rok', all: 'Całość' };
const CHART_RANGE_MONTHS = { month: 1, quarter: 3, year: 12 };

// Pozycje na listach zaczynają się wielką literą, a w środku zdań te same słowa małą.
const capital = text => text[0].toLocaleUpperCase('pl-PL') + text.slice(1);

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

// Tydzień z zaznaczonym „Brak pomiarów”. Jeśli jednak jest w nim pomiar, liczy się pomiar.
const isInWeek = (item, monday) => isDay(item.date) && weekOf(item.date).start === monday;
const isUnmeasuredWeek = (monday, notes, measurements) => notes.some(note => note.tags?.includes('nomeasure') && isInWeek(note, monday))
  && !measurements.some(item => isInWeek(item, monday));

// Dopisuje do wpisu samopoczucia drugi z tego samego tygodnia. Nic nie ginie i nic się nie powtarza.
function joinNotes(note, extra) {
  const lines = [note.text, extra.text].map(text => (text || '').trim());
  let other = note.other || '';
  if (extra.other && !other.split(', ').includes(extra.other)) {
    const both = [other, extra.other].filter(Boolean).join(', ');
    if (both.length <= NOTE_OTHER_LENGTH) other = both;
    else lines.push(extra.other); // nie mieści się w „Inne”, więc trafia do tekstu
  }
  const text = lines.reduce((all, line) => !line || all.includes(line) ? all : all ? `${all}\n${line}` : line, '');
  const tags = Object.keys(NOTE_TAGS).filter(tag => note.tags?.includes(tag) || extra.tags?.includes(tag));
  return Object.assign(note, { text, tags, other });
}

// Jeden wpis samopoczucia na tydzień. Zostaje najstarszy, więc każde urządzenie łączy tak samo.
function oneNotePerWeek(notes) {
  const weeks = new Map();
  const byAge = [...notes].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const extra = new Set(byAge.filter(note => {
    if (!isDay(note.date)) return false;
    const week = weekOf(note.date).start;
    if (!weeks.has(week)) return !weeks.set(week, note);
    return joinNotes(weeks.get(week), note);
  }));
  return notes.filter(note => !extra.has(note));
}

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
      ? { type: trainingType(text(item.type)), description: item.description, intensity: text(item.intensity), ...(Number.isInteger(item.minutes) && item.minutes > 0 && item.minutes <= 1440 ? { minutes: item.minutes } : {}), ...(Number.isInteger(item.calories) && item.calories > 0 && item.calories <= 3000 ? { calories: item.calories } : {}) }
      : null,
    notes: item => {
      const tags = Object.keys(NOTE_TAGS).filter(tag => Array.isArray(item.tags) && item.tags.includes(tag));
      const other = text(item.other).trim().slice(0, NOTE_OTHER_LENGTH);
      return text(item.text) || tags.length || other ? { text: text(item.text), ...(tags.length ? { tags } : {}), ...(other ? { other } : {}) } : null;
    },
    summaries: item => {
      const fields = {};
      REPORT_TRAININGS.forEach(type => {
        const { count, minutes, kind } = item[type] || {};
        const number = (value, max) => Number.isInteger(value) && value > 0 && value <= max ? value : 0;
        const clean = { count: number(count, REPORT_LIMITS.count), minutes: number(minutes, REPORT_LIMITS.minutes) };
        const name = text(kind).replace(/\s+/g, ' ').trim().slice(0, REPORT_KIND_LENGTH);
        if (name) clean.kind = name;
        if (clean.count || clean.minutes || name) fields[type] = clean;
      });
      if (!Object.keys(fields).length && item.none === true) fields.none = true; // zaznaczone „Bez treningów”
      return Object.keys(fields).length && weekOf(item.date).start === item.date ? fields : null;
    }
  };
})();
// Identyfikator trafia do kodu strony, więc dopuszczamy tylko litery, cyfry i „_”.
const MEASUREMENT_ID = /^[a-z]_\w+$/;

function cleanProfile(profile) {
  const { birthDate, goal, startDate, sentDate } = profile || {};
  const height = Number(profile?.height);
  const calories = Math.round(Number(profile?.calories));
  const dietitianEmail = cleanEmail(profile?.dietitianEmail);
  const clean = {
    ...(isDay(birthDate) && birthDate >= '1900-01-01' && birthDate <= dayKey(new Date()) ? { birthDate } : {}),
    ...(height >= 50 && height <= 250 ? { height } : {}),
    ...(Object.hasOwn(GOALS, goal) ? { goal } : {}),
    ...(calories >= 800 && calories <= 6000 ? { calories } : {}),
    ...(isDay(startDate) && startDate <= dayKey(new Date()) ? { startDate } : {}),
    ...(isDay(sentDate) && sentDate <= dayKey(new Date()) ? { sentDate } : {}),
    ...(dietitianEmail ? { dietitianEmail } : {})
  };
  return Object.keys(clean).length ? clean : null;
}

function readProfile() {
  return cleanProfile(JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'));
}

// Tygodnie, które skończyły się przed przekazaniem raportu, dietetyk już ma. Raport ich drugi raz nie sprawdza, a zmiana wymaga potwierdzenia.
// Tydzień, w którym poszedł raport, jeszcze trwał, więc liczy się jako nowy. Pusty tekst = nic nie było przekazane.
const firstUnsentDay = () => { const sent = readProfile()?.sentDate; return sent ? weekOf(sent).start : ''; };
// Dni sprzed tygodnia 0 nie ma w raporcie wcale.
function isSentWeek(date) {
  const start = readProfile()?.startDate;
  return isDay(date) && date < firstUnsentDay() && (!start || date >= weekOf(start).start);
}
const sentText = () => `Raport z tymi danymi jest już przekazany (${parseDay(readProfile().sentDate).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })}). Dietetyk zobaczy zmianę dopiero w następnym raporcie.`;
// Pytanie przed zmianą. dates: dzień wpisu, a przy poprawianiu także jego dawny dzień.
const confirmSentChange = (...dates) => !dates.some(isSentWeek) || confirm(`${sentText()}\n\nZmienić mimo to?`);
// Przy usuwaniu to samo ostrzeżenie w jednym oknie z pytaniem.
const confirmDelete = (question, date) => confirm(isSentWeek(date) ? `${sentText()}\n\n${question}` : question);

function saveProfile(profile) {
  if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  else localStorage.removeItem(PROFILE_KEY);
  renderNavGoal(); // sync.js
}

// Imię i nazwisko do raportu, z Ustawień. Tylko w tej przeglądarce: nazwa klucza trzyma je poza kopią danych i synchronizacją.
const REPORT_NAME_KEY = 'dieta_report_name_v1'; // { first, last }

function readReportName() {
  let name = null;
  try { name = JSON.parse(localStorage.getItem(REPORT_NAME_KEY)); } catch { /* uszkodzony zapis: puste pola */ }
  const clean = value => typeof value === 'string' ? value.trim().slice(0, 60) : '';
  return { first: clean(name?.first), last: clean(name?.last) };
}

function saveReportName({ first, last }) {
  if (first || last) localStorage.setItem(REPORT_NAME_KEY, JSON.stringify({ first, last }));
  else localStorage.removeItem(REPORT_NAME_KEY);
}

// Adres dietetyka jest w „Moich danych”, więc synchronizuje się między urządzeniami. Zły adres liczy się jak brak.
const OLD_EMAIL_KEY = 'dieta_dietitian_email_v1'; // do wersji 65 adres był tylko na jednym urządzeniu
const cleanEmail = value => /^[^\s@,;?&<>"]+@[^\s@,;?&<>"]+\.[^\s@,;?&<>".]+$/.test(String(value || '').trim()) ? String(value).trim().slice(0, 120) : '';
const readDietitianEmail = () => readProfile()?.dietitianEmail || '';

function moveOldEmail() {
  const old = localStorage.getItem(OLD_EMAIL_KEY);
  if (old === null) return;
  if (!readDietitianEmail()) saveProfile(cleanProfile({ ...readProfile(), dietitianEmail: old }));
  localStorage.removeItem(OLD_EMAIL_KEY);
}
moveOldEmail();

const sharedActions = {
  weights: [],
  circumferences: [],
  trainings: [],
  notes: [],
  summaries: [], // treningi w tygodniu, wpisane w module „Dla dietetyka”
  editedId: null, // wpis otwarty w oknie do poprawy, null = nowy
  messageTimer: null,

  loadData() {
    this.weights = JSON.parse(localStorage.getItem(WEIGHT_KEY) || '[]');
    this.circumferences = JSON.parse(localStorage.getItem(CIRCUMFERENCE_KEY) || '[]');
    this.trainings = JSON.parse(localStorage.getItem(TRAINING_KEY) || '[]').map(item => ({ ...item, type: trainingType(item.type) }));
    this.notes = oneNotePerWeek(JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'));
    this.summaries = JSON.parse(localStorage.getItem(TRAINING_WEEKS_KEY) || '[]');
  },

  saveData() {
    localStorage.setItem(WEIGHT_KEY, JSON.stringify(this.weights));
    localStorage.setItem(CIRCUMFERENCE_KEY, JSON.stringify(this.circumferences));
    localStorage.setItem(TRAINING_KEY, JSON.stringify(this.trainings));
    localStorage.setItem(NOTES_KEY, JSON.stringify(this.notes));
    localStorage.setItem(TRAINING_WEEKS_KEY, JSON.stringify(this.summaries));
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

  setTodayDate(kinds) {
    const today = dayKey(new Date());
    kinds.forEach(kind => {
      const input = document.getElementById(`${kind}-date`);
      input.value = today;
      if (kind === 'weight' || kind === 'circumference') input.max = today; // pomiar nie może być z przyszłości
    });
  },

  // Pomiary z tygodnia, w którym leży podana data.
  entriesInWeek(list, date) {
    const week = weekOf(date);
    return byDate(list).filter(item => item.date >= week.start && item.date <= week.end);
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

  // Wybrany dzień blokuje pozostałe. Gdy jego pomiar usunięto, nie ma czego odznaczyć, więc nic nie blokuje.
  startLocked(date) {
    const start = this.startDate();
    return Boolean(start) && start !== date && [...this.weights, ...this.circumferences].some(item => item.date === start);
  },

  renderEntry(id, kind, content, date) {
    const locked = date && this.startLocked(date);
    return `
      <div class="measurement-item">
        <div class="measurement-info">${content}</div>
        <div class="measurement-actions">
          ${date ? `<label class="start-check ${locked ? 'is-locked' : ''}" title="${locked ? `Najpierw odznacz ${this.formatDate(this.startDate())}` : 'Od tego dnia liczą się zmiany i tabela dla dietetyka'}"><input type="checkbox" data-click="app.toggleStart('${date}')" ${date === this.startDate() ? 'checked' : ''} ${locked ? 'disabled' : ''} />start pomiarów</label>` : ''}
          <button type="button" data-click="app.${kind === 'Note' ? 'editNote' : `show${kind}Dialog`}('${id}')">popraw</button>
          <button type="button" data-click="app.delete${kind}('${id}')">usuń</button>
        </div>
      </div>
    `;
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

  // Data w zdaniu. Dzień jako nazwa wpisu: dayNameHtml.
  formatDate(dateStr) {
    return parseDay(dateStr).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
};

// ---------- Synchronizacja (sync.js) ----------

const MEASUREMENTS_FILE = 'pomiary.json';
const MEASUREMENT_KEYS = { weights: WEIGHT_KEY, circumferences: CIRCUMFERENCE_KEY, trainings: TRAINING_KEY, notes: NOTES_KEY, summaries: TRAINING_WEEKS_KEY };
const MEASUREMENT_NAMES = { weights: 'Waga', circumferences: 'Obwody', trainings: 'Trening', notes: 'Samopoczucie', summaries: 'Treningi w tygodniu' };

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
      base = await checkMassLoss(state, remote, file, local[file], base, 'Brakuje pomiarów', count => `Na tym urządzeniu nie ma ${count} wpisów, które są na GitHubie.`, undefined, Object.keys(local[file]).filter(key => key !== PROFILE_ENTRY).length);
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
        label: (item, key) => key === PROFILE_ENTRY ? 'Moje dane (wzrost, cel, start pomiarów, e-mail dietetyka)' : `${MEASUREMENT_NAMES[key.split('/')[0]]}, ${app.formatDate(item.date)}`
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
