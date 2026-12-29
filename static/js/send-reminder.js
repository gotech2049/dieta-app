// Przypomnienia: o planie posiłków, dzisiejszym ruchu, pomiarze co tydzień, treningach z zakończonych tygodni i wysłaniu pomiarów co dwa tygodnie.
// Każde ma jedno miejsce: na stronie głównej i na górze swojego modułu.
// Czyta dane prosto z pamięci przeglądarki, żeby strona główna nie musiała wczytywać całych Pomiarów.

const SEND_EVERY_DAYS = 14; // jak w formularzu dietetyka
const MEASURE_EVERY_DAYS = 7;
const ACTIVITY_FROM_HOUR = 14; // porannego treningu ze Stravy wcześniej jeszcze nie widać

const isReminderDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
const reminderDate = date => new Date(`${date}T00:00:00`).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
const reminderAge = (date, now) => Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(`${date}T00:00:00`)) / 86400000);

function reminderData(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

// Daty zapisanych pomiarów, od najstarszej.
function measuredDates(key) {
  const list = reminderData(key);
  return (Array.isArray(list) ? list : []).map(item => item?.date).filter(isReminderDate).sort();
}

// Bieżący tydzień ma zaznaczony „Brak pomiarów”.
function isMeasurementSkipped(now) {
  const back = (now.getDay() + 6) % 7;
  const day = offset => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + offset);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const notes = reminderData('measurements_notes_v1');
  return Array.isArray(notes) && notes.some(note => Array.isArray(note?.tags) && note.tags.includes('nomeasure') && note.date >= day(0) && note.date <= day(6));
}

// Tekst przypomnienia o pomiarach albo pusty. Waga i obwody mają być tego samego dnia, więc przypomnienie jest jedno, od dnia wcześniej.
// Tydzień liczy się od tego z nich, który był dawniej. Czego nigdy nie mierzono, o tym nie przypomina.
function measureReminder(now = new Date()) {
  if (isMeasurementSkipped(now)) return '';
  const all = [['waga', 'wagi', 'measurements_weight_v1'], ['obwody', 'obwodów', 'measurements_circumference_v1']]
    .map(([name, missing, key]) => ({ name, missing, last: measuredDates(key).pop() })).filter(({ last }) => last);
  if (!all.length) return '';
  const last = all.map(item => item.last).sort()[0];
  const age = reminderAge(last, now);
  if (age < MEASURE_EVERY_DAYS - 1) return '';
  const left = all.filter(item => reminderAge(item.last, now) > 0);
  if (left.length < all.length) return `Dokończ dzisiejsze pomiary: brakuje ${left[0].missing}.`;
  return `${age < MEASURE_EVERY_DAYS ? 'Jutro czas' : 'Czas'} na pomiary: ${all.map(({ name }) => name).join(' i ')}. Ostatnie: ${reminderDate(last)}.`;
}

// Tekst przypomnienia o wysyłce albo pusty, gdy jeszcze nie czas lub od ostatniej wysyłki nie ma nowych pomiarów.
function sendReminder(now = new Date()) {
  const dates = ['measurements_weight_v1', 'measurements_circumference_v1'].flatMap(measuredDates).sort();
  const profile = reminderData('measurements_profile_v1');
  const sent = isReminderDate(profile?.sentDate) ? profile.sentDate : '';
  const since = sent || (isReminderDate(profile?.startDate) ? profile.startDate : dates[0]);
  if (!since || !(dates[dates.length - 1] > since) || reminderAge(since, now) < SEND_EVERY_DAYS - 1) return ''; // od dnia wcześniej
  return `${reminderAge(since, now) < SEND_EVERY_DAYS ? 'Jutro czas' : 'Czas'} wysłać pomiary dietetykowi.${sent ? ` Ostatnio: ${reminderDate(sent)}.` : ''}`;
}

// Zakończone tygodnie bez treningów dla dietetyka, albo pusty tekst. Zasady jak w dietitian.js: liczy się od poniedziałku
// po starcie pomiarów, a tydzień jest gotowy, gdy ma wpis, trening dodany ręcznie albo zaznaczone „Bez treningów”.
function trainingReminder(now = new Date()) {
  const types = ['strength', 'cardio', 'interval', 'sport', 'other'];
  const list = key => { const data = reminderData(key); return Array.isArray(data) ? data : []; };
  const day = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  const plus = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const profile = reminderData('measurements_profile_v1');
  const start = isReminderDate(profile?.startDate) ? profile.startDate : ['measurements_weight_v1', 'measurements_circumference_v1'].flatMap(measuredDates).sort()[0];
  if (!start) return '';
  const trainings = list('measurements_training_v1');
  const summaries = list('measurements_training_weeks_v1');
  const missing = [];
  const first = new Date(`${start}T00:00:00`);
  for (let week = plus(first, 7 - (first.getDay() + 6) % 7); day(plus(week, 6)) < day(now); week = plus(week, 7)) {
    const [from, to] = [day(week), day(plus(week, 6))];
    const summary = summaries.find(item => item?.date === from);
    const isDone = summary?.none || types.some(type => summary?.[type]?.count || summary?.[type]?.minutes)
      || trainings.some(item => item?.date >= from && item.date <= to);
    const isSent = isReminderDate(profile?.sentDate) && to < profile.sentDate; // te tygodnie dietetyk już ma
    if (!isDone && !isSent) missing.push(week);
  }
  if (!missing.length) return '';
  const last = dietWeekName(day(missing[missing.length - 1]), 'tydzień');
  return `Uzupełnij treningi dla dietetyka: ${missing.length === 1 ? last : `brakuje tygodni: ${missing.length}, ostatni to ${last}`}.`;
}

// Tekst o planie posiłków albo pusty. Od poniedziałku do piątku o bieżącym tygodniu, w weekend o następnym.
// Gdy planera na tym urządzeniu nigdy nie otwarto, nie ma o czym przypominać.
function planReminder(now = new Date()) {
  if (!localStorage.getItem('planner_premium_active_week_v1')) return '';
  const isWeekend = [0, 6].includes(now.getDay());
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7 + (isWeekend ? 7 : 0));
  const start = [monday.getFullYear(), String(monday.getMonth() + 1).padStart(2, '0'), String(monday.getDate()).padStart(2, '0')].join('-');
  // Oba szkice: przygotowany następny tydzień staje się bieżącym dopiero po otwarciu planera.
  const isPlanned = ['planner_premium_weekly_draft_v1', 'planner_premium_next_draft_v1'].map(reminderData)
    .some(draft => draft?.startDate === start && Object.values(draft.meals || {}).some(day => Object.values(day || {}).some(meal => meal?.name)));
  if (isPlanned) return '';
  return isWeekend ? `Zaplanuj następny tydzień (${weekDates(start)}).` : `Plan na ten tydzień (${weekDates(start)}) jest pusty.`;
}

// Krótki tekst o dniu treningu na stronę główną, od popołudnia. W „Treningach” jest pełny: activityAlert.
function activityReminder(now = new Date()) {
  if (now.getHours() < ACTIVITY_FROM_HOUR) return '';
  const stored = reminderData('measurements_training_v1');
  const copy = readStrava();
  const today = dayKey(now);
  const due = workoutDue({ trainings: Array.isArray(stored) ? stored : [], copy, today });
  if (!due) return '';
  const source = !copy ? '' : dayKey(new Date(copy.fetchedAt)) === today ? ` Strava z godz. ${stravaHour(copy)}.` : ' Dzisiejszych danych ze Stravy jeszcze nie ma.';
  return `${due}${source}`;
}

// Kafelek strony głównej: samo „co zrobić”, bo daty i szczegóły są na górze modułu. texts: [początek pełnego tekstu, skrót], ostatni skrót jest domyślny.
const tileText = (reminder, ...texts) => () => {
  const full = reminder();
  return full && texts.find(([start]) => full.startsWith(start))[1];
};

// Kafelki strony głównej i paski na górze modułów. Każda strona ma tylko swoje. Ostrzeżenia dopisuje health.js.
const REMINDERS = {
  'plan-reminder-tile': tileText(planReminder, ['Zaplanuj', 'Zaplanuj następny tydzień'], ['', 'Plan tygodnia jest pusty']),
  'plan-reminder': planReminder,
  'activity-reminder-tile': tileText(activityReminder, ['', 'Dziś pora na trening']),
  'measure-reminder-tile': tileText(measureReminder, ['Jutro', 'Jutro zrób pomiary'], ['Dokończ', 'Dokończ pomiary'], ['', 'Zrób pomiary']),
  'measure-reminder': measureReminder,
  'training-reminder-tile': tileText(trainingReminder, ['', 'Uzupełnij treningi']),
  'send-reminder-tile': tileText(sendReminder, ['Jutro', 'Jutro wyślij raport'], ['', 'Wyślij raport']),
  'send-reminder': sendReminder
};

function renderReminders() {
  Object.entries(REMINDERS).forEach(([id, reminder]) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = reminder();
    element.hidden = !element.textContent;
  });
  if (document.querySelector('.nav-warnings')) renderNavWarnings(); // health.js, na stronach modułów
}

// pageshow działa też po powrocie strzałką „wstecz”.
window.addEventListener('pageshow', renderReminders);
window.addEventListener('storage', renderReminders);

// Strona główna sama pobiera świeżą kopię ze Stravy, żeby nie przypominała o ruchu, który już był.
window.addEventListener('pageshow', async () => {
  if (!document.getElementById('activity-reminder-tile')) return;
  const config = readSyncConfig();
  if (!config) localStorage.removeItem(STRAVA_KEY); // odłączone urządzenie nie trzyma kopii
  else if (new Date().getHours() >= ACTIVITY_FROM_HOUR) await fetchStrava(config).catch(() => {}); // bez internetu zostaje ostatnia
  renderReminders();
});
