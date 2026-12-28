// Przypomnienie o wysłaniu pomiarów dietetykowi co dwa tygodnie: na stronie głównej i w module „Dla dietetyka”.
// Czyta dane prosto z pamięci przeglądarki, żeby strona główna nie musiała wczytywać całych Pomiarów.

const SEND_EVERY_DAYS = 14; // jak w formularzu dietetyka

// Tekst przypomnienia albo pusty, gdy jeszcze nie czas lub od ostatniej wysyłki nie ma nowych pomiarów.
function sendReminder(now = new Date()) {
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  };
  const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const dates = ['measurements_weight_v1', 'measurements_circumference_v1']
    .flatMap(key => { const list = read(key); return Array.isArray(list) ? list : []; })
    .map(item => item?.date).filter(isDate).sort();
  const profile = read('measurements_profile_v1');
  const sent = isDate(profile?.sentDate) ? profile.sentDate : '';
  const since = sent || (isDate(profile?.startDate) ? profile.startDate : dates[0]);
  if (!since || !(dates[dates.length - 1] > since)) return '';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (Math.round((today - new Date(`${since}T00:00:00`)) / 86400000) < SEND_EVERY_DAYS) return '';
  return `Czas wysłać pomiary dietetykowi.${sent ? ` Ostatnio: ${new Date(`${sent}T00:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}`;
}

// Kafelek na stronie głównej. pageshow działa też po powrocie strzałką „wstecz”.
window.addEventListener('pageshow', () => {
  const tile = document.getElementById('send-reminder-tile');
  if (!tile) return;
  tile.textContent = sendReminder();
  tile.hidden = !tile.textContent;
});
