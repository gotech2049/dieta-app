// Przypomnienia: o pomiarze co tydzień, o treningach z zakończonych tygodni i o wysłaniu pomiarów dietetykowi co dwa tygodnie.
// Czyta dane prosto z pamięci przeglądarki, żeby strona główna nie musiała wczytywać całych Pomiarów.

const SEND_EVERY_DAYS = 14; // jak w formularzu dietetyka
const MEASURE_EVERY_DAYS = 7;

const isReminderDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
const reminderDate = date => new Date(`${date}T00:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
const reminderAge = (date, now) => Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(`${date}T00:00:00`)) / 86400000);

function reminderData(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

// Daty zapisanych pomiarów, od najstarszej.
function measuredDates(key) {
  const list = reminderData(key);
  return (Array.isArray(list) ? list : []).map(item => item?.date).filter(isReminderDate).sort();
}

// Bieżący tydzień ma w „Samopoczuciu” zaznaczony „brak pomiarów”.
function isMeasurementSkipped(now) {
  const back = (now.getDay() + 6) % 7;
  const day = offset => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + offset);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const notes = reminderData('measurements_notes_v1');
  return Array.isArray(notes) && notes.some(note => Array.isArray(note?.tags) && note.tags.includes('nomeasure') && note.date >= day(0) && note.date <= day(6));
}

// Tekst przypomnienia o pomiarze albo pusty. Waga i obwody osobno; czego nigdy nie mierzono, o tym nie przypomina.
function measureReminder(now = new Date()) {
  if (isMeasurementSkipped(now)) return '';
  const due = [['wagi', 'measurements_weight_v1'], ['obwodów', 'measurements_circumference_v1']]
    .map(([name, key]) => ({ name, last: measuredDates(key).pop() }))
    .filter(({ last }) => last && reminderAge(last, now) >= MEASURE_EVERY_DAYS);
  if (!due.length) return '';
  return `Czas na pomiar ${due.map(({ name }) => name).join(' i ')}. Ostatni: ${reminderDate(due.map(({ last }) => last).sort().pop())}.`;
}

// Tekst przypomnienia o wysyłce albo pusty, gdy jeszcze nie czas lub od ostatniej wysyłki nie ma nowych pomiarów.
function sendReminder(now = new Date()) {
  const dates = ['measurements_weight_v1', 'measurements_circumference_v1'].flatMap(measuredDates).sort();
  const profile = reminderData('measurements_profile_v1');
  const sent = isReminderDate(profile?.sentDate) ? profile.sentDate : '';
  const since = sent || (isReminderDate(profile?.startDate) ? profile.startDate : dates[0]);
  if (!since || !(dates[dates.length - 1] > since) || reminderAge(since, now) < SEND_EVERY_DAYS) return '';
  return `Czas wysłać pomiary dietetykowi.${sent ? ` Ostatnio: ${reminderDate(sent)}.` : ''}`;
}

// Zakończone tygodnie bez treningów dla dietetyka, albo pusty tekst. Zasady jak w dietitian.js: liczy się od poniedziałku
// po starcie pomiarów, a tydzień jest gotowy, gdy ma wpis, trening dodany ręcznie albo zaznaczone „bez treningów”.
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
    if (!isDone) missing.push(week);
  }
  if (!missing.length) return '';
  const short = date => date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
  const last = missing[missing.length - 1];
  const dates = `${short(last)}–${short(plus(last, 6))}`;
  return `Uzupełnij treningi dla dietetyka: ${missing.length === 1 ? `tydzień ${dates}` : `brakuje tygodni: ${missing.length}, ostatni ${dates}`}.`;
}

// Kafelki na stronie głównej. pageshow działa też po powrocie strzałką „wstecz”.
window.addEventListener('pageshow', () => {
  [['measure-reminder-tile', measureReminder], ['training-reminder-tile', trainingReminder], ['send-reminder-tile', sendReminder]].forEach(([id, reminder]) => {
    const tile = document.getElementById(id);
    if (!tile) return;
    tile.textContent = reminder();
    tile.hidden = !tile.textContent;
  });
});
