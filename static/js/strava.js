// Treningi ze Stravy: podgląd na stronie „Treningi” i kalorie w Pomiarach (calories.js). Pobiera je automat w prywatnym repozytorium (tools/strava),
// a tutaj czytamy gotowy plik z gałęzi „strava”.
// Zasady Stravy: kopia najwyżej 7 dni i tylko dla właścicielki konta. Dlatego te treningi mają własny klucz,
// spoza kopii danych (backup.js), i nie łączą się z wpisami ręcznymi ani z tabelą dla dietetyka. W module „Dla dietetyka” są tylko podpowiedzią na ekranie.

const STRAVA_LATE = 2 * 86400000; // po tylu dniach bez nowej kopii coś jest nie tak
const STRAVA_CHECK_EVERY = 15 * 60000;

// Tygodnie od poniedziałku do niedzieli, od bieżącego wstecz. Tygodnie bez treningu też są na liście, a tygodni sprzed startu diety nie ma.
function groupStravaWeeks(trainings, today = dayKey(new Date()), first = dietStartWeek() || '') {
  const weeks = [];
  const oldest = trainings.map(item => item.date).sort()[0];
  let week = weekOf(today);
  do {
    const { start, end } = week;
    weeks.push({ start, end, items: trainings.filter(item => item.date >= start && item.date <= end) });
    const before = parseDay(start);
    before.setDate(before.getDate() - 7);
    week = weekOf(dayKey(before));
  } while (oldest && week.end >= oldest && week.start >= first);
  return weeks;
}


// Sumujemy sekundy i zaokrąglamy raz, żeby wynik zgadzał się ze Stravą.
const formatTime = list => formatMinutes(Math.round(sumOf(list, 'seconds') / 60));
const formatKm = meters => `${(meters / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} km`;

const STRAVA_PERIODS = { month: 5, quarter: 13, year: 53 }; // ile tygodni na wykresie. Bez „Całość”: kopia ze Stravy obejmuje rok
const STRAVA_PLOT = 160; // px: wysokość najwyższego słupka i linii nad nimi, ta sama w measurements.css
const TREND_MIN_WEEKS = 3; // z dwóch tygodni trend jeszcze nic nie mówi

// Prosta najlepiej dopasowana do wartości: [początek, koniec] albo null, gdy tygodni jest za mało.
function trendLine(values) {
  if (values.length < TREND_MIN_WEEKS) return null;
  const middle = (values.length - 1) / 2;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const slope = values.reduce((sum, value, i) => sum + (i - middle) * (value - mean), 0) / values.reduce((sum, _, i) => sum + (i - middle) ** 2, 0);
  return [mean - slope * middle, mean + slope * middle];
}

// Wielkości na wykresie, w kolejności kafelków. show: pełny opis tygodnia, short: liczba nad słupkiem (jednostka jest w tytule).
const STRAVA_METRICS = {
  count: { label: 'Liczba', title: 'Liczba treningów w tygodniu', value: list => list.length, show: list => `${list.length} × trening`, short: String },
  time: {
    goal: WEEK_MINUTES * 60, // activity.js
    label: 'Czas', title: 'Czas treningów w tygodniu (godziny:minuty)', value: list => sumOf(list, 'seconds'), show: formatTime,
    short: seconds => { const minutes = Math.round(seconds / 60); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; }
  },
  distance: {
    label: 'Kilometry', title: 'Kilometry w tygodniu', value: list => sumOf(list, 'distance'), show: list => formatKm(sumOf(list, 'distance')),
    short: meters => (meters / 1000).toLocaleString('pl-PL', { maximumFractionDigits: meters < 10000 ? 1 : 0 })
  },
  calories: { label: 'Kalorie', title: 'Kalorie spalone na treningach w tygodniu', value: list => sumOf(list, 'calories'), show: list => formatCalories(list) || 'brak danych', short: String }
};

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
  period: 'quarter', // klucz STRAVA_PERIODS
  chosenWeek: 0, // ile tygodni wstecz, 0 = bieżący: słupek wykresu i lista pod nim
  checkedAt: 0,

  read: readStrava, // activity.js

  async update() {
    const config = readSyncConfig();
    if (!config) localStorage.removeItem(STRAVA_KEY); // odłączone urządzenie nie trzyma kopii
    else if (Date.now() - this.checkedAt > STRAVA_CHECK_EVERY) {
      this.checkedAt = Date.now();
      try {
        await fetchStrava(config);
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
    empty.hidden = Boolean(data) || !readSyncConfig(); // o braku połączenia mówi już nagłówek
    empty.textContent = 'Nie ma treningów ze Stravy z ostatnich dni. Sprawdź na GitHubie, w repozytorium z danymi, zakładkę Actions → Strava.';
    this.renderStatus(data);
    if (!data) return;
    const trainings = mergeStravaDuplicates(data.activities);
    this.renderRecent(trainings);
    const weeks = groupStravaWeeks(trainings);
    this.renderChart(weeks);
    document.getElementById('strava-week-name').textContent = this.weekTitle(weeks[this.chosenWeek]);
    document.getElementById('strava-week-prev').disabled = this.chosenWeek === weeks.length - 1;
    ['today', 'next'].forEach(step => { document.getElementById(`strava-week-${step}`).disabled = this.chosenWeek === 0; });
    document.getElementById('strava-list').innerHTML = this.renderWeek(weeks[this.chosenWeek]);
  },

  // Pod nagłówkiem: kiedy ostatnio pobrano treningi, np. „Ostatnie dane ze Stravy: dziś, 14:37”.
  renderStatus(data) {
    const status = document.getElementById('strava-status');
    status.hidden = !data;
    if (!data) return;
    const fetched = new Date(data.fetchedAt);
    const days = Math.round((parseDay(dayKey(new Date())) - parseDay(dayKey(fetched))) / 86400000);
    const day = ['dziś', 'wczoraj'][days] || fetched.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    const late = Date.now() - fetched > STRAVA_LATE;
    status.textContent = `${late ? 'Brak nowych danych ze Stravy od' : 'Ostatnie dane ze Stravy:'} ${day}, ${fetched.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
    status.classList.toggle('is-warning', late);
  },

  renderRecent(trainings) {
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    document.getElementById('strava-recent-range').textContent = `${this.shortDay(dayKey(from))}\u2060–\u2060${this.shortDay(dayKey(today))}.${today.getFullYear()}`;
    const { recent, earlier } = stravaRecent(trainings);
    const tile = (label, value, before) => `
      <div class="metric-tile">
        <span class="metric-label">${label}</span>
        <span class="metric-value">${value}</span>
        <span class="metric-sub">poprzednie 7 dni: <span class="keep-together">${before}</span></span>
      </div>`;
    document.getElementById('strava-recent').innerHTML =
      tile('Treningi', recent.length, earlier.length)
      + tile('Czas', formatTime(recent), formatTime(earlier))
      + tile('Kilometry', formatKm(sumOf(recent, 'distance')), formatKm(sumOf(earlier, 'distance')))
      + tile('Kalorie', formatCalories(recent) || '0 kcal', formatCalories(earlier) || '0 kcal');
  },

  // \u2060: daty nie łamią się na telefonie
  weekTitle: ({ start }) => dietWeekName(start).replace('–', '\u2060–\u2060'),

  shortDay: day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' }),

  // Tygodnie z wybranego okresu, wśród których jest wybrany. Starsze pokazują się, gdy wybrany wyjdzie poza wykres.
  renderChart(allWeeks) {
    this.chosenWeek = Math.min(this.chosenWeek, allWeeks.length - 1);
    const size = STRAVA_PERIODS[this.period];
    const first = Math.floor(this.chosenWeek / size) * size;
    const weeks = allWeeks.slice(first, first + size);
    const chosen = this.chosenWeek - first;
    const numbers = weeks.map(week => dietWeekNumber(week.start));
    const dates = `${this.shortDay(weeks[weeks.length - 1].start)}–${this.shortDay(weeks[0].end)}`;
    document.getElementById('strava-chart-range').textContent = weeks.length === 1 ? this.weekTitle(weeks[0])
      : numbers[weeks.length - 1] === null ? `Tygodnie ${dates}` : `Tygodnie ${numbers[weeks.length - 1]}–${numbers[0]} (${dates})`;
    document.getElementById('strava-periods').innerHTML = Object.keys(STRAVA_PERIODS).map(key =>
      `<button type="button" class="chart-filter-btn ${key === this.period ? 'is-active' : ''}" aria-pressed="${key === this.period}" data-click="app.showStravaPeriod('${key}')">${PERIODS[key]}</button>`).join('');
    const metric = STRAVA_METRICS[this.metric];
    document.getElementById('strava-metrics').innerHTML = Object.entries(STRAVA_METRICS).map(([key, { label }]) =>
      `<button type="button" class="chart-filter-btn ${key === this.metric ? 'is-active' : ''}" aria-pressed="${key === this.metric}" data-click="app.showStravaMetric('${key}')">${label}</button>`).join('');
    document.getElementById('strava-chart-title').textContent = metric.title;
    const lists = weeks.map(week => week.items);
    const describe = index => lists[index].length ? metric.show(lists[index]) : 'bez treningu';
    const values = lists.map(metric.value);
    const { goal = 0 } = metric;
    const max = Math.max(...values, goal, 1);
    document.getElementById('strava-readout').innerHTML = `<span class="week-name">${this.weekTitle(weeks[chosen])}</span> <strong>${describe(chosen)}</strong>`;
    // Od najstarszego. Pod słupkiem jest numer tygodnia diety, daty widać po wybraniu tygodnia.
    const chart = document.getElementById('strava-chart');
    const every = weeks.length > 13 ? 4 : 1; // przy roku co czwarty numer, a wynik tylko przy wybranym tygodniu
    chart.classList.toggle('is-dense', weeks.length > 7);
    chart.classList.toggle('is-long', every > 1);
    chart.style.maxWidth = `${weeks.length * 110}px`; // kilka tygodni nie rozjeżdża się na cały ekran
    chart.innerHTML = weeks.map((week, index) => `
      <button type="button" class="${[!(first + index) && 'is-current', goal && values[index] >= goal && 'is-good'].filter(Boolean).join(' ')}" data-click="app.chooseStravaWeek('${first + index}')" aria-pressed="${index === chosen}" aria-label="${this.weekTitle(week)}: ${describe(index)}">
        <span class="strava-value">${every > 1 && index !== chosen ? '' : values[index] ? metric.short(values[index]) : '–'}</span>
        <span class="strava-bar" style="height: ${values[index] ? Math.max(3, Math.round(values[index] / max * STRAVA_PLOT)) : 0}px"></span>
        <span class="strava-day">${numbers[index] === null || (first + index) % every ? '' : `<span class="strava-word">tydz. </span>${numbers[index]}`}</span>
      </button>`).reverse().join('') + this.chartLines(values.map((value, index) => ({ value, running: !(first + index) })).reverse(), goal, max);
    document.getElementById('strava-legend').innerHTML = [
      goal && `<span class="is-goal">zalecane minimum: ${formatMinutes(goal / 60)} ruchu w tygodniu</span>`,
      chart.querySelector('.strava-trend') && '<span>trend z pełnych tygodni</span>',
      !first && '<span class="is-current">ten tydzień jeszcze trwa</span>'
    ].filter(Boolean).join('');
  },

  // Linia celu i linia trendu nad słupkami. weeks: od najstarszego; tydzień, który trwa, nie zaniża trendu.
  chartLines(weeks, goal, max) {
    const y = value => (1 - Math.min(max, Math.max(0, value)) / max) * 100;
    const x = index => (index + 0.5) / weeks.length * 100;
    const full = weeks.filter(week => !week.running).map(week => week.value);
    const trend = full.some(Boolean) && trendLine(full);
    return `<svg class="strava-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${goal ? `<line class="strava-goal" x1="0" x2="100" y1="${y(goal)}" y2="${y(goal)}" />` : ''}
      ${trend ? `<line class="strava-trend" x1="${x(0)}" x2="${x(full.length - 1)}" y1="${y(trend[0])}" y2="${y(trend[1])}" />` : ''}
    </svg>`;
  },

  renderWeek({ items }) {
    if (!items.length) return '<div class="strava-week is-empty"><span class="strava-sum">bez treningu</span></div>';
    const distance = sumOf(items, 'distance');
    // Jeden opis: wysiłek, a po nim suma. Przy jednym rodzaju wysiłku jego czas to już suma.
    const weights = healthWeights(); // health.js
    const groups = effortGroups(items, item => trainingEffort(item, weights));
    const several = groups.length > 1;
    const kinds = groups.map(({ key, label, some }) => `${some.length} × ${key || several ? label : 'trening'}${several ? ` (${formatTime(some)})` : ''}`).join(', ');
    const sum = [kinds, `${several ? 'razem ' : ''}${formatTime(items)}`, distance ? formatKm(distance) : '', formatCalories(items)].filter(Boolean).join(' · ');
    return `
      <div class="strava-week">
        <span class="strava-sum">${sum}</span>
        <div class="measurement-list">${items.map(item => this.renderTraining(item, weights)).join('')}</div>
      </div>`;
  },

  renderTraining(item, weights) {
    const details = [
      EFFORTS[trainingEffort(item, weights)]?.label,
      formatTime([item]),
      item.distance ? formatKm(item.distance) : '',
      item.calories ? `${item.calories} kcal` : '',
      item.copies > 1 ? `połączone zapisy: ${item.copies}` : ''
    ].filter(Boolean).join(' · ');
    return `
      <div class="measurement-item"><div class="measurement-info">
        <div class="measurement-date">${dayNameHtml(item.date, { time: item.local.slice(11) })}</div>
        <div class="measurement-value">${app.escapeHtml(item.name) || 'Trening'}</div>
        <div class="measurement-meta">${details}</div>
      </div></div>`;
  }
};

app.moveStravaWeek = step => {
  strava.chosenWeek = step === 'today' ? 0 : Math.max(0, strava.chosenWeek + (step === 'prev' ? 1 : -1));
  strava.render();
};

app.showStravaPeriod = period => {
  if (Object.hasOwn(STRAVA_PERIODS, period)) strava.period = period;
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
