// Treningi ze Stravy: podgląd w zakładce „Treningi”. Pobiera je automat w prywatnym repozytorium (tools/strava),
// a tutaj czytamy gotowy plik z gałęzi „strava”.
// Zasady Stravy: kopia najwyżej 7 dni i tylko dla właścicielki konta. Dlatego te treningi mają własny klucz,
// spoza kopii danych (backup.js), i nie łączą się z wpisami ręcznymi ani z tabelą dla dietetyka.

const STRAVA_KEY = 'dieta_strava_v1'; // { fetchedAt, activities }
const STRAVA_MAX_AGE = 7 * 86400000;
const STRAVA_LATE = 2 * 86400000; // po tylu dniach bez nowej kopii coś jest nie tak
const STRAVA_CHECK_EVERY = 15 * 60000;
const STRAVA_FIRST_WEEKS = 4; // tyle tygodni przed „pokaż wcześniejsze”

const STRAVA_KINDS = {
  strength: ['WeightTraining'],
  interval: ['HighIntensityIntervalTraining', 'Crossfit'],
  flexibility: ['Yoga', 'Pilates'],
  sport: ['Dance', 'Soccer', 'Tennis', 'Padel', 'Pickleball', 'Racquetball', 'Squash', 'Badminton', 'TableTennis', 'Basketball', 'Volleyball', 'Cricket', 'Golf', 'RockClimbing'],
  other: ['Workout', '']
};

// Nazwa jest dokładniejsza niż rodzaj: „Zajęcia: zumba” bywa w Stravie zwykłym „Workout”.
function stravaKind(type, name) {
  const text = name.toLowerCase();
  if (/interwa|interval|hiit|tabata/.test(text)) return 'interval';
  if (/zajęcia|zumba|aerobik|aerobic|fitness/.test(text)) return 'sport';
  if (/siłow|siłown|strength/.test(text)) return 'strength';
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

// Tygodnie od poniedziałku do niedzieli, od bieżącego wstecz. Tygodnie bez treningu też są na liście.
function groupStravaWeeks(trainings, today = dayKey(new Date())) {
  const weeks = [];
  const oldest = trainings.map(item => item.date).sort()[0];
  let week = weekOf(today);
  do {
    const { start, end } = week;
    weeks.push({ start, end, items: trainings.filter(item => item.date >= start && item.date <= end) });
    const before = parseDay(start);
    before.setDate(before.getDate() - 7);
    week = weekOf(dayKey(before));
  } while (oldest && week.end >= oldest);
  return weeks;
}

const formatMinutes = minutes => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} godz.${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

// Sumujemy sekundy i zaokrąglamy raz, żeby wynik zgadzał się ze Stravą.
const formatTime = list => formatMinutes(Math.round(list.reduce((total, item) => total + item.seconds, 0) / 60));
const formatKm = meters => `${(meters / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} km`;

const strava = {
  showAll: false,
  checkedAt: 0,

  read() {
    try {
      const data = cleanStrava(JSON.parse(localStorage.getItem(STRAVA_KEY) || 'null'));
      if (!data) localStorage.removeItem(STRAVA_KEY); // także kopia starsza niż 7 dni
      return data;
    } catch {
      localStorage.removeItem(STRAVA_KEY);
      return null;
    }
  },

  async update() {
    const config = readSyncConfig();
    if (!config) localStorage.removeItem(STRAVA_KEY); // odłączone urządzenie nie trzyma kopii
    else if (Date.now() - this.checkedAt > STRAVA_CHECK_EVERY) {
      this.checkedAt = Date.now();
      try {
        const response = await githubRequest(config, '/contents/strava.json?ref=strava', { accept: 'application/vnd.github.raw+json' });
        if (response.status === 404) localStorage.removeItem(STRAVA_KEY); // automat nieustawiony albo wyłączony
        else if (response.ok) {
          const data = cleanStrava(await response.json());
          if (data) localStorage.setItem(STRAVA_KEY, JSON.stringify(data));
        }
      } catch {
        this.checkedAt = 0; // bez internetu zostaje ostatnia kopia
      }
    }
    this.render();
  },

  render() {
    const data = this.read();
    document.getElementById('strava-section').hidden = !data;
    if (!data) return;
    const trainings = mergeStravaDuplicates(data.activities);
    const status = document.getElementById('strava-status');
    const late = Date.now() - Date.parse(data.fetchedAt) > STRAVA_LATE;
    status.textContent = `${late ? 'Automat nie pobrał nowych treningów. Ostatnio' : 'Pobrano'}: ${new Date(data.fetchedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}`;
    status.classList.toggle('is-done', !late);
    const weeks = groupStravaWeeks(trainings);
    const shown = this.showAll ? weeks : weeks.slice(0, STRAVA_FIRST_WEEKS);
    document.getElementById('strava-list').innerHTML = shown.map((week, index) => this.renderWeek(week, index)).join('');
    const more = document.getElementById('strava-more');
    more.hidden = weeks.length <= STRAVA_FIRST_WEEKS;
    more.textContent = this.showAll ? 'Pokaż mniej' : `Pokaż wcześniejsze tygodnie (${weeks.length - STRAVA_FIRST_WEEKS})`;
  },

  renderWeek({ start, end, items }, index) {
    const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    const name = ['Ten tydzień', 'Poprzedni tydzień'][index];
    const title = `<strong>${name ? `${name}, ` : ''}${short(start)}–${short(end)}</strong>`;
    if (!items.length) return `<div class="strava-week is-empty">${title}<span class="strava-sum">bez treningu</span></div>`;
    const distance = items.reduce((total, item) => total + item.distance, 0);
    const calories = items.reduce((total, item) => total + item.calories, 0);
    const without = items.filter(item => !item.calories).length;
    const sum = [
      `${items.length} × trening`,
      formatTime(items),
      distance ? formatKm(distance) : '',
      calories ? `${calories} kcal${without ? ` (brak danych: ${without})` : ''}` : ''
    ].filter(Boolean).join(' · ');
    const kinds = Object.entries(TRAINING_LABELS).map(([kind, label]) => {
      const some = items.filter(item => item.kind === kind);
      const km = some.reduce((total, item) => total + item.distance, 0);
      return some.length ? `<li>${some.length} × ${label}: ${formatTime(some)}${km ? `, ${formatKm(km)}` : ''}</li>` : '';
    }).join('');
    return `
      <details class="strava-week" ${index < 2 ? 'open' : ''}>
        <summary>${title}<span class="strava-sum">${sum}</span></summary>
        <ul>${kinds}</ul>
        <div class="measurement-list">${items.map(item => this.renderTraining(item)).join('')}</div>
      </details>`;
  },

  renderTraining(item) {
    const details = [
      TRAINING_LABELS[item.kind],
      formatTime([item]),
      item.distance ? formatKm(item.distance) : '',
      item.calories ? `${item.calories} kcal` : '',
      item.copies > 1 ? `połączone zapisy: ${item.copies}` : ''
    ].filter(Boolean).join(' · ');
    return `
      <div class="measurement-item"><div class="measurement-info">
        <div class="measurement-date">${app.formatDate(item.date)}, ${item.local.slice(11)}</div>
        <div class="measurement-value">${app.escapeHtml(item.name) || 'Trening'}</div>
        <div class="measurement-meta">${details}</div>
      </div></div>`;
  }
};

app.toggleStrava = () => {
  strava.showAll = !strava.showAll;
  strava.render();
};

// Po measurements.js, więc app.init() już się wykonało.
window.addEventListener('load', () => {
  strava.update();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) strava.update(); });
});
