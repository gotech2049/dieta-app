// Treningi ze Stravy: podgląd na stronie „Treningi” i kalorie w Pomiarach (calories.js). Pobiera je automat w prywatnym repozytorium (tools/strava),
// a tutaj czytamy gotowy plik z gałęzi „strava”.
// Zasady Stravy: kopia najwyżej 7 dni i tylko dla właścicielki konta. Dlatego te treningi mają własny klucz,
// spoza kopii danych (backup.js), i nie łączą się z wpisami ręcznymi ani z tabelą dla dietetyka. W module „Dla dietetyka” są tylko podpowiedzią na ekranie.

const STRAVA_KEY = 'dieta_strava_v1'; // { fetchedAt, activities }
const STRAVA_MAX_AGE = 7 * 86400000;
const STRAVA_LATE = 2 * 86400000; // po tylu dniach bez nowej kopii coś jest nie tak
const STRAVA_CHECK_EVERY = 15 * 60000;

const STRAVA_KINDS = {
  strength: ['WeightTraining'],
  interval: ['HighIntensityIntervalTraining', 'Crossfit'],
  flexibility: ['Yoga', 'Pilates'],
  sport: ['Dance', 'Soccer', 'Tennis', 'Padel', 'Pickleball', 'Racquetball', 'Squash', 'Badminton', 'TableTennis', 'Basketball', 'Volleyball', 'Cricket', 'Golf', 'RockClimbing'],
  walk: ['Walk'],
  other: ['Workout', '']
};

// Nazwa jest dokładniejsza niż rodzaj: „Zajęcia: zumba” bywa w Stravie zwykłym „Workout”.
function stravaKind(type, name) {
  const text = name.toLowerCase();
  if (/interwa|interval|hiit|tabata/.test(text)) return 'interval';
  if (/zajęcia|zumba|aerobik|aerobic|fitness/.test(text)) return 'sport';
  if (/siłow|siłown|strength/.test(text)) return 'strength';
  if (/spacer/.test(text)) return 'walk';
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

const sumOf = (list, field) => list.reduce((total, item) => total + item[field], 0);
// Sumujemy sekundy i zaokrąglamy raz, żeby wynik zgadzał się ze Stravą.
const formatTime = list => formatMinutes(Math.round(sumOf(list, 'seconds') / 60));
// Spacery liczymy osobno, poza sumą treningów.
const withoutWalks = list => list.filter(item => !isWalk(item.kind));
const onlyWalks = list => list.filter(item => isWalk(item.kind));
const formatKm = meters => `${(meters / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} km`;

const STRAVA_CHART_WEEKS = 8; // tyle mieści się z podpisami na telefonie
// Wielkości na wykresie. show: pełny opis tygodnia, short: liczba nad słupkiem (jednostka jest w tytule).
const STRAVA_METRICS = {
  time: {
    label: 'Czas', title: 'Ile czasu ćwiczyłam w kolejnych tygodniach (godziny:minuty)', value: list => sumOf(list, 'seconds'), show: formatTime,
    short: seconds => { const minutes = Math.round(seconds / 60); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; }
  },
  distance: {
    label: 'Kilometry', title: 'Ile kilometrów zrobiłam w kolejnych tygodniach', value: list => sumOf(list, 'distance'), show: list => formatKm(sumOf(list, 'distance')),
    short: meters => (meters / 1000).toLocaleString('pl-PL', { maximumFractionDigits: meters < 10000 ? 1 : 0 })
  },
  calories: { label: 'Kalorie', title: 'Ile kalorii spaliłam w kolejnych tygodniach', value: list => sumOf(list, 'calories'), show: list => formatCalories(list) || 'brak danych', short: String },
  count: { label: 'Liczba', title: 'Ile razy ćwiczyłam w kolejnych tygodniach', value: list => list.length, show: list => `${list.length} × trening`, short: String },
  walks: { label: 'Spacery', pick: onlyWalks, none: 'bez spaceru', title: 'Ile czasu spacerowałam w kolejnych tygodniach (godziny:minuty)', value: list => sumOf(list, 'seconds'), show: list => formatWalks(list) }
};

STRAVA_METRICS.walks.short = STRAVA_METRICS.time.short;

function formatWalks(list) {
  const distance = sumOf(list, 'distance');
  return `${list.length} × spacer, ${formatTime(list)}${distance ? `, ${formatKm(distance)}` : ''}`;
}

// Suma kalorii z informacją, ilu treningom ich brakuje. Pusty tekst = żaden ich nie ma.
function formatCalories(list) {
  const calories = sumOf(list, 'calories');
  const without = list.filter(item => !item.calories).length;
  return calories ? `${calories} kcal${without ? ` (brak danych: ${without})` : ''}` : '';
}

// Dziś i sześć poprzednich dni, a dla porównania siedem dni przed nimi.
function stravaRecent(trainings, today = dayKey(new Date())) {
  const back = days => {
    const date = parseDay(today);
    date.setDate(date.getDate() - days);
    return dayKey(date);
  };
  return {
    recent: trainings.filter(item => item.date >= back(6) && item.date <= today),
    earlier: trainings.filter(item => item.date >= back(13) && item.date < back(6))
  };
}

const strava = {
  metric: 'time',
  chosenWeek: 0, // ile tygodni wstecz, 0 = bieżący: słupek wykresu i lista pod nim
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
    if (app.renderStravaHints) return app.renderStravaHints(); // podpowiedzi w „Dla dietetyka”
    if (!document.getElementById('strava-section')) return app.renderCalories(); // zakładka „Kalorie” w Pomiarach
    app.renderActivityAlert(); // trainings.js
    const data = this.read();
    document.getElementById('strava-section').hidden = !data;
    const empty = document.getElementById('strava-empty');
    empty.hidden = Boolean(data);
    empty.textContent = readSyncConfig()
      ? 'Nie ma treningów ze Stravy z ostatnich dni. Sprawdź na GitHubie, w repozytorium z danymi, zakładkę Actions → Strava.'
      : 'Treningi ze Stravy zobaczysz po połączeniu tego urządzenia z GitHubem w Ustawieniach.';
    if (!data) return;
    const trainings = mergeStravaDuplicates(data.activities);
    const status = document.getElementById('strava-status');
    const late = Date.now() - Date.parse(data.fetchedAt) > STRAVA_LATE;
    status.textContent = `${late ? 'Automat nie pobrał nowych treningów. Ostatnio' : 'Pobrano ze Stravy'}: ${new Date(data.fetchedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}`;
    status.className = late ? 'week-status' : 'measurement-meta';
    this.renderRecent(trainings);
    const weeks = groupStravaWeeks(trainings);
    this.renderChart(weeks);
    document.getElementById('strava-week-name').textContent = this.weekTitle(weeks[this.chosenWeek], this.chosenWeek);
    document.getElementById('strava-week-prev').disabled = this.chosenWeek === weeks.length - 1;
    document.getElementById('strava-week-next').disabled = this.chosenWeek === 0;
    document.getElementById('strava-list').innerHTML = this.renderWeek(weeks[this.chosenWeek]);
  },

  renderRecent(trainings) {
    const { recent, earlier } = stravaRecent(withoutWalks(trainings));
    const walks = stravaRecent(onlyWalks(trainings));
    const tile = (label, value, before) => `
      <div class="metric-tile">
        <span class="metric-label">${label}</span>
        <span class="metric-value">${value}</span>
        <span class="metric-sub">poprzednio: ${before}</span>
      </div>`;
    document.getElementById('strava-recent').innerHTML =
      tile('Treningi', recent.length, earlier.length)
      + tile('Czas', formatTime(recent), formatTime(earlier))
      + tile('Kilometry', formatKm(sumOf(recent, 'distance')), formatKm(sumOf(earlier, 'distance')))
      + tile('Kalorie', formatCalories(recent) || '0 kcal', formatCalories(earlier) || '0 kcal')
      + (walks.recent.length || walks.earlier.length ? tile('Spacery (osobno)', formatTime(walks.recent), formatTime(walks.earlier)) : '');
  },

  weekTitle({ start, end }, index) {
    const name = ['Ten tydzień', 'Poprzedni tydzień'][index];
    return `${name ? `${name}, ` : ''}${this.shortDay(start)}–${this.shortDay(end)}`;
  },

  shortDay: day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' }),

  // Osiem tygodni, wśród których jest wybrany. Starsze pokazują się, gdy wybrany wyjdzie poza wykres.
  renderChart(allWeeks) {
    this.chosenWeek = Math.min(this.chosenWeek, allWeeks.length - 1);
    const first = Math.floor(this.chosenWeek / STRAVA_CHART_WEEKS) * STRAVA_CHART_WEEKS;
    const weeks = allWeeks.slice(first, first + STRAVA_CHART_WEEKS);
    const chosen = this.chosenWeek - first;
    document.getElementById('strava-chart-range').textContent = first ? `Tygodnie ${this.shortDay(weeks[weeks.length - 1].start)}–${this.shortDay(weeks[0].end)}` : 'Ostatnie 8 tygodni';
    const metric = STRAVA_METRICS[this.metric];
    document.getElementById('strava-metrics').innerHTML = Object.entries(STRAVA_METRICS).map(([key, { label }]) =>
      `<button type="button" class="chart-filter-btn ${key === this.metric ? 'is-active' : ''}" aria-pressed="${key === this.metric}" data-click="app.showStravaMetric('${key}')">${label}</button>`).join('');
    document.getElementById('strava-chart-title').textContent = metric.title;
    const { pick = withoutWalks, none = 'bez treningu' } = metric;
    const lists = weeks.map(week => pick(week.items));
    const describe = index => lists[index].length ? metric.show(lists[index]) : none;
    const values = lists.map(metric.value);
    const max = Math.max(...values, 1);
    document.getElementById('strava-readout').innerHTML = `${this.weekTitle(weeks[chosen], this.chosenWeek)}: <strong>${describe(chosen)}</strong>`;
    // Od najstarszego. Pod słupkiem jest poniedziałek, od którego zaczął się tydzień.
    document.getElementById('strava-chart').innerHTML = weeks.map((week, index) => `
      <button type="button" class="${first + index ? '' : 'is-current'}" data-click="app.chooseStravaWeek('${first + index}')" aria-pressed="${index === chosen}" aria-label="${this.weekTitle(week, first + index)}: ${describe(index)}">
        <span class="strava-value">${values[index] ? metric.short(values[index]) : '–'}</span>
        <span class="strava-bar" style="height: ${values[index] ? Math.max(3, Math.round(values[index] / max * 140)) : 0}px"></span>
        <span class="strava-day">${this.shortDay(week.start)}${first + index ? '' : '<br />trwa'}</span>
      </button>`).reverse().join('');
  },

  renderWeek({ items }) {
    if (!items.length) return '<div class="strava-week is-empty"><span class="strava-sum">bez treningu</span></div>';
    const trainings = withoutWalks(items);
    const walks = onlyWalks(items);
    const distance = sumOf(trainings, 'distance');
    const sum = [
      ...(trainings.length ? [
        `${trainings.length} × trening`,
        formatTime(trainings),
        distance ? formatKm(distance) : '',
        formatCalories(trainings)
      ] : ['bez treningu']),
      walks.length ? `osobno ${formatWalks(walks)}` : ''
    ].filter(Boolean).join(' · ');
    const kinds = Object.entries(TRAINING_LABELS).map(([kind, label]) => {
      const some = items.filter(item => item.kind === kind);
      const km = sumOf(some, 'distance');
      return some.length ? `<li>${some.length} × ${label}: ${formatTime(some)}${km ? `, ${formatKm(km)}` : ''}</li>` : '';
    }).join('');
    return `
      <div class="strava-week">
        <span class="strava-sum">${sum}</span>
        <ul>${kinds}</ul>
        <div class="measurement-list">${items.map(item => this.renderTraining(item)).join('')}</div>
      </div>`;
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

app.moveStravaWeek = step => {
  strava.chosenWeek = Math.max(0, strava.chosenWeek + (step === 'prev' ? 1 : -1));
  strava.render();
};

app.showStravaMetric = metric => {
  if (Object.hasOwn(STRAVA_METRICS, metric)) strava.metric = metric;
  strava.render();
};
app.chooseStravaWeek = index => {
  strava.chosenWeek = Number(index);
  strava.render();
};

// Po trainings.js, więc app.init() już się wykonało.
window.addEventListener('load', () => {
  strava.update();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) strava.update(); });
});
