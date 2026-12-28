// Treningi ze Stravy: podgląd w zakładce „Treningi”. Pobiera je automat w prywatnym repozytorium (tools/strava),
// a tutaj czytamy gotowy plik z gałęzi „strava”.
// Zasady Stravy: kopia najwyżej 7 dni i tylko dla właścicielki konta. Dlatego te treningi mają własny klucz,
// spoza kopii danych (backup.js), i nie łączą się z wpisami ręcznymi ani z tabelą dla dietetyka.

const STRAVA_KEY = 'dieta_strava_v1'; // { fetchedAt, activities }
const STRAVA_MAX_AGE = 7 * 86400000;
const STRAVA_LATE = 2 * 86400000; // po tylu dniach bez nowej kopii coś jest nie tak
const STRAVA_CHECK_EVERY = 15 * 60000;
const STRAVA_FIRST = 10; // tyle treningów na liście przed „pokaż wszystkie”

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
  const seconds = value => Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const activities = data.activities.flatMap(item => {
    const start = Date.parse(item?.start);
    const local = typeof item?.local === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(item.local) ? item.local : '';
    if (!Number.isSafeInteger(item?.id) || !Number.isFinite(start) || !isDay(local.slice(0, 10))) return [];
    const text = value => typeof value === 'string' ? value.slice(0, 200) : '';
    return [{ id: item.id, name: text(item.name), type: text(item.type), start: item.start, local, elapsed: seconds(item.elapsed), moving: seconds(item.moving), calories: seconds(item.calories) }];
  });
  return { fetchedAt: data.fetchedAt, activities };
}

// Ten sam trening z dwóch aplikacji: zapisy nakładają się w czasie przynajmniej w połowie krótszego z nich.
// Zostaje zapis z kaloriami, a przy równych szansach dłuższy.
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
    minutes: Math.round((best.moving || best.elapsed) / 60),
    copies: rest.length + 1
  })).sort((a, b) => b.start.localeCompare(a.start));
}

const formatMinutes = minutes => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} godz.${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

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
    this.renderWeeks(trainings);
    const shown = this.showAll ? trainings : trainings.slice(0, STRAVA_FIRST);
    document.getElementById('strava-list').innerHTML = shown.map(item => `
      <div class="measurement-item"><div class="measurement-info">
        <div class="measurement-date">${app.formatDate(item.date)}, ${item.local.slice(11)}</div>
        <div class="measurement-value">${app.escapeHtml(item.name) || 'Trening'}</div>
        <div class="measurement-meta">${[TRAINING_LABELS[item.kind], formatMinutes(item.minutes), item.calories ? `${item.calories} kcal` : '', item.copies > 1 ? `połączone zapisy: ${item.copies}` : ''].filter(Boolean).join(' · ')}</div>
      </div></div>`).join('') || '<p class="measurement-meta">Brak treningów z ostatniego roku.</p>';
    const more = document.getElementById('strava-more');
    more.hidden = trainings.length <= STRAVA_FIRST;
    more.textContent = this.showAll ? 'Pokaż mniej' : `Pokaż wszystkie (${trainings.length})`;
  },

  renderWeeks(trainings) {
    const day = back => {
      const date = new Date();
      date.setDate(date.getDate() - 7 * back);
      return dayKey(date);
    };
    const tile = (label, back) => {
      const list = app.entriesInWeek(trainings, day(back));
      const sum = field => list.reduce((total, item) => total + item[field], 0);
      const kinds = Object.entries(TRAINING_LABELS).map(([kind, name]) => {
        const some = list.filter(item => item.kind === kind);
        return some.length ? `${some.length} × ${name}, ${formatMinutes(some.reduce((total, item) => total + item.minutes, 0))}` : '';
      }).filter(Boolean);
      return `
        <div class="metric-tile">
          <span class="metric-label">${label}</span>
          <span class="metric-value">${list.length ? formatMinutes(sum('minutes')) : '0 min'}</span>
          ${sum('calories') ? `<span class="metric-sub">${sum('calories')} kcal</span>` : ''}
          ${(kinds.length ? kinds : ['bez treningu']).map(text => `<span class="metric-sub">${text}</span>`).join('')}
        </div>`;
    };
    document.getElementById('strava-metrics').innerHTML = tile('Ten tydzień', 0) + tile('Poprzedni tydzień', 1);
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
