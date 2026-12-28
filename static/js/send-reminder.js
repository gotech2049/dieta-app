// Przypomnienia: o pomiarze co tydzień i o wysłaniu pomiarów dietetykowi co dwa tygodnie.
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

// Tekst przypomnienia o pomiarze albo pusty. Waga i obwody osobno; czego nigdy nie mierzono, o tym nie przypomina.
function measureReminder(now = new Date()) {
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

// Kafelki na stronie głównej. pageshow działa też po powrocie strzałką „wstecz”.
window.addEventListener('pageshow', () => {
  [['measure-reminder-tile', measureReminder], ['send-reminder-tile', sendReminder]].forEach(([id, reminder]) => {
    const tile = document.getElementById(id);
    if (!tile) return;
    tile.textContent = reminder();
    tile.hidden = !tile.textContent;
  });
});
