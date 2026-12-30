// Pomiary i postępy: waga, obwody, kalorie i samopoczucie. Raport dla dietetyka jest w dietitian.js.
// Dane, daty i synchronizacja są w measurements-data.js.

// Suma zmian obwodów zmierzonych w obu pomiarach, jak w tabeli dla dietetyka. null = nic wspólnego.
function circumferenceDifference(entry, earlier) {
  const fields = Object.keys(CIRCUMFERENCE_LABELS).filter(field => entry?.[field] && earlier?.[field]);
  return fields.length ? fields.reduce((sum, field) => sum + entry[field] - earlier[field], 0) : null;
}

const daysBetween = (from, to) => Math.round((parseDay(to) - parseDay(from)) / 86400000);
// Kolor zmiany według celu: 'good' = zgodnie z celem, 'watch' = w drugą stronę, '' = bez oceny (brak celu albo zmiana w granicy błędu).
// kind: 'kg', 'cm' (jeden obwód) albo 'cmTotal' (suma obwodów).
const STEADY_WEIGHT = 0.02; // przy utrzymaniu wagi: do 2% wagi to zwykłe wahanie
const TONE_LIMITS = { kg: 0.1, cm: CM_ERROR, cmTotal: CM_TOTAL_ERROR };
const STEADY_CM = { cm: 2, cmTotal: 4 };

function goalTone(value, kind, { goal, height, weight }) {
  if (!goal) return '';
  if (goal === 'maintain') return Math.abs(value) <= (kind === 'kg' ? (weight || 0) * STEADY_WEIGHT : STEADY_CM[kind]) ? 'good' : 'watch';
  if (isNoise(value, TONE_LIMITS[kind])) return '';
  if (goal === 'gain') return value > 0 ? 'good' : 'watch';
  // Przy zbyt niskiej wadze dalszy ubytek nie jest sukcesem, choćby celem była redukcja.
  const tooLow = weight && height && weight / (height / 100) ** 2 < LOW_BMI;
  return (value < 0) !== Boolean(tooLow) ? 'good' : 'watch';
}

const NOTE_WEEKS = 26; // tyle tygodni do wyboru w „Samopoczuciu”

// Ile tygodni dzieli dwa pomiary, licząc tygodnie od poniedziałku. 2 i więcej = był tydzień bez pomiaru.
const weeksBetween = (from, to) => daysBetween(weekOf(from).start, weekOf(to).start) / 7;
// Do czego porównana jest zmiana, np. „od tygodnia 5”. W tym samym tygodniu albo bez numeru tygodnia jest data.
const sinceText = (from, to) => dietWeekNumber(from) === null || weekOf(from).start === weekOf(to).start
  ? `od ${parseDay(from).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', ...(from.slice(0, 4) === to.slice(0, 4) ? {} : { year: 'numeric' }) })}`
  : `od tygodnia ${dietWeekNumber(from)}`;
const weekTitle = (date, word) => dietWeekName(date, word).replace('–', '\u2060–\u2060'); // daty nie łamią się na telefonie
// Linia wykresu: ciągła, a przez tygodnie bez pomiaru przerywana. points: [{ x, y, date }].
const chartLines = points => points.slice(1).map((point, i) =>
  `<line x1="${points[i].x}" y1="${points[i].y}" x2="${point.x}" y2="${point.y}" stroke="#52e5d1" stroke-width="2" stroke-linecap="round" ${weeksBetween(points[i].date, point.date) > 1 ? 'stroke-dasharray="3 6" opacity="0.7"' : ''} />`).join('');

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

let app = {
  ...sharedActions,
  currentTab: 'weight',
  editedNoteId: null,
  currentChartRange: 'quarter', // okres wykresu i list w zakładkach Waga i Obwody
  listWeek: null, // przy okresie „Tydzień”: poniedziałek pokazywanego tygodnia
  chartSeries: 'weight', // w zakładce Obwody: pole obwodu, np. 'waist', albo 'all'
  circumferenceSeries: 'all', // ostatni wybór w zakładce Obwody

  init() {
    this.loadData();
    this.importLegacyData();
    this.fixIds();
    this.refresh();
    this.addExtraReadings();
    window.addEventListener('resize', () => this.drawChart());
    // Zapis w drugiej karcie: wczytaj go, żeby następny zapis stąd nie usunął tamtego wpisu.
    window.addEventListener('storage', () => {
      this.loadData();
      this.refresh();
    });
    // Powrót przyciskiem przeglądarki może pokazać stronę z pamięci, np. ze starym celem.
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      this.loadData();
      this.refresh();
    });
    const chart = document.getElementById('weight-chart');
    chart.addEventListener('pointermove', event => this.showChartPoint(event));
    chart.addEventListener('pointerdown', event => this.showChartPoint(event));
    chart.addEventListener('pointerleave', () => this.hideChartPoint());
    document.getElementById('note-tags').innerHTML = Object.entries(NOTE_TAGS).map(([tag, label]) => `<label><input type="checkbox" value="${tag}" />${capital(label)}</label>`).join('')
      + '<label><input type="checkbox" id="note-other-check" />Inne</label>';
    document.getElementById('note-other-check').addEventListener('change', event => {
      this.showNoteOther();
      if (event.target.checked) document.getElementById('note-other').focus();
    });
    document.getElementById('note-date').addEventListener('change', () => this.showNoteWeek());
    this.setTodayDate(['weight', 'circumference']);
    ['weight', 'circumference'].forEach(kind => {
      document.querySelector(`#${kind}-reasons .note-tags`).innerHTML = SKIP_REASONS.map(tag => `<label><input type="checkbox" value="${tag}" />${capital(NOTE_TAGS[tag])}</label>`).join('');
      document.getElementById(`${kind}-date`).addEventListener('change', () => this.showEntryWeek(kind));
      document.getElementById(`${kind}-skip`).addEventListener('change', () => this.showSkipFields(kind));
    });
    this.fillNoteWeeks();
    this.fillNoteForm();
    this.openFromReport();
    window.addEventListener('hashchange', () => this.openFromReport());
  },

  // Wejście z listy braków w raporcie dla dietetyka, np. app-measurements.html#circumference.
  openFromReport() {
    document.getElementById('back-to-report').hidden = !sessionStorage.getItem(REPORT_DRAFT_KEY);
    const target = location.hash.slice(1);
    if (['weight', 'circumference', 'notes'].includes(target)) this.switchTab(target);
    // „Zaznacz” przy tygodniu bez pomiarów: wybrany tydzień i zaznaczony „Brak pomiarów” w oknie pomiaru, powód wybiera się samemu.
    const week = target.startsWith('notes-') ? target.slice(6) : '';
    if (!isDay(week)) return;
    this.switchTab('weight');
    this.showWeightDialog();
    document.getElementById('weight-date').value = week;
    this.showEntryWeek('weight');
    document.getElementById('weight-skip').checked = true;
    this.showSkipFields('weight');
  },

  refresh() {
    this.render();
    this.drawChart();
    this.updateMetrics();
    this.renderCalories(); // calories.js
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

  showSeries(series) {
    this.chartSeries = series;
    if (series !== 'weight') this.circumferenceSeries = series;
    this.drawChart();
  },

  // Przyciski wyboru w zakładce Obwody: tylko te, które mają pomiary. Waga ma jeden wykres, więc bez przycisków.
  renderSeriesButtons() {
    const shown = this.chartSeries === 'weight' ? [] : Object.keys(CIRCUMFERENCE_LABELS).filter(series => series === this.chartSeries || this.seriesEntries(series).length);
    ['chart-series', 'chart-series-label'].forEach(id => { document.getElementById(id).hidden = !shown.length || this.currentChartRange === 'week'; });
    document.getElementById('chart-series').innerHTML = [...shown, ...(shown.length ? ['all'] : [])].map(series =>
      `<button type="button" class="chart-filter-btn series-btn ${series === this.chartSeries ? 'is-active' : ''}" aria-pressed="${series === this.chartSeries}" data-click="app.showSeries('${series}')">${series === 'all' ? 'Wszystkie' : CHART_SERIES[series]}</button>`).join('');
  },

  // Wartości jednej serii wykresu: [{ date, value }].
  seriesEntries(series) {
    return series === 'weight'
      ? this.weights
      : this.circumferences.filter(c => c[series]).map(c => ({ id: c.id, date: c.date, value: c[series] }));
  },

  // Mały wykres dla każdego obwodu. Wspólny czas i ta sama wysokość 1 cm, więc nachylenia można porównywać.
  drawAllCharts() {
    const area = document.getElementById('all-charts');
    const all = Object.keys(CIRCUMFERENCE_LABELS)
      .filter(series => this.seriesEntries(series).length)
      .map(series => ({ series, data: this.getFilteredEntries(this.seriesEntries(series)) }));
    document.getElementById('chart-preview').textContent = all.length
      ? 'Kliknij obwód, aby go powiększyć.'
      : 'Dodaj pierwszy pomiar, a pojawią się tu wykresy.';
    area.innerHTML = all.map(({ series, data }) => {
      const last = data[data.length - 1];
      const unit = seriesUnit(series);
      return `
        <button type="button" class="mini-chart" data-click="app.showSeries('${series}')">
          <span class="mini-name">${CHART_SERIES[series]}</span>
          <span class="mini-value">${last ? `${formatKg(last.value)} ${unit}` : '–'}</span>
          <svg aria-hidden="true"></svg>
          <span class="mini-change">${!last ? 'brak w tym okresie' : data.length > 1 ? `${this.toned(last.value - data[0].value, unit, formatChange(last.value - data[0].value, unit))} ${sinceText(data[0].date, last.date)}` : 'jeden pomiar'}</span>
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
        date: d.date,
        x: timeSpan ? 5 + (parseDay(d.date).getTime() - firstTime) / timeSpan * (width - 10) : width / 2,
        y: height / 2 - (d.value - middles[i].middle) / valueSpan * (height - 10)
      }));
      const end = points[points.length - 1];
      svg.innerHTML = `${chartLines(points)}<circle cx="${end.x}" cy="${end.y}" r="4" fill="#52e5d1" />`;
    });
  },

  getFilteredEntries(entries) {
    const sorted = byDate(entries);
    if (this.currentChartRange === 'week') return sorted.filter(entry => weekOf(entry.date).start === this.listWeek);
    const months = CHART_RANGE_MONTHS[this.currentChartRange];
    if (!months) return sorted;
    const start = new Date();
    start.setMonth(start.getMonth() - months);
    return sorted.filter(w => w.date >= dayKey(start));
  },

  drawChart() {
    this.renderSeriesButtons();
    const chart = document.getElementById('weight-chart');
    const preview = document.getElementById('chart-preview');
    const showAll = this.chartSeries === 'all';
    const isWeek = this.renderListWeek();
    document.getElementById('chart-wrap').hidden = preview.hidden = isWeek; // z jednego pomiaru nie ma wykresu, wystarczy lista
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
      const change = data.length > 1 ? ` | Zmiana ${sinceText(data[0].date, last.date)}: ${this.toned(last.value - data[0].value, unit, formatChange(last.value - data[0].value, unit))}` : '';
      preview.innerHTML = `${isWeight ? 'Aktualna waga' : `${seriesName}, ostatni pomiar`}: ${formatKg(last.value)} ${unit}${change}${data.some((d, i) => i && weeksBetween(data[i - 1].date, d.date) > 1) ? ' | Linia przerywana: tygodnie bez pomiaru' : ''}`;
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
    const plotLeft = left + 12; // pierwsza kropka nie dotyka liczb na osi
    const plotWidth = width - plotLeft - right;
    const x = time => span ? plotLeft + (time - firstTime) / span * plotWidth : plotLeft + plotWidth / 2;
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

    // Dzień, od którego liczą się zmiany, ma różową kropkę, tej samej wielkości co pozostałe.
    const start = points.find(p => p.entry.date === this.startDate());
    const startDot = start ? `<circle id="chart-start" cx="${start.x}" cy="${start.y}" r="4" fill="#ff6edb" stroke="#070c16" stroke-width="2" />` : '';

    const last = points[points.length - 1];
    const dots = points.length <= 60 ? points : [last];
    chart.innerHTML = `
      <svg width="${width}" height="${height}" role="img" aria-label="Wykres: ${seriesName}, pomiarów: ${data.length}. Wszystkie wartości są na liście w zakładce ${isWeight ? 'Waga' : 'Obwody'}.">
        ${grid}${labels}
        ${chartLines(points.map(p => ({ x: p.x, y: p.y, date: p.entry.date })))}
        ${dots.map(p => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#52e5d1" stroke="#070c16" stroke-width="2" />`).join('')}${startDot}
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
    tooltip.textContent = `${this.formatDate(point.entry.date)}: ${formatKg(point.entry.value)} ${seriesUnit(this.chartSeries)}${point.entry.date === this.startDate() ? ' · start' : ''}`;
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
    if (range === 'week') this.listWeek = weekOf(byDate(this.rangeEntries()).pop()?.date || dayKey(new Date())).start; // na początek tydzień ostatniego pomiaru
    document.querySelectorAll('[data-weight-range]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.weightRange === range));
    this.render();
    this.drawChart();
  },

  rangeEntries() {
    return this.currentTab === 'circumference' ? this.circumferences : this.weights;
  },

  // Strzałki przy okresie „Tydzień”: od tygodnia najstarszego pomiaru do bieżącego. Zwraca, czy ten okres jest wybrany.
  renderListWeek() {
    const isWeek = this.currentChartRange === 'week';
    document.getElementById('list-week-nav').hidden = !isWeek;
    if (!isWeek) return false;
    const today = weekOf(dayKey(new Date())).start;
    const oldest = weekOf(byDate(this.rangeEntries())[0]?.date || today).start;
    document.getElementById('list-week-name').textContent = weekTitle(this.listWeek);
    document.getElementById('list-week-prev').disabled = this.listWeek <= oldest;
    ['today', 'next'].forEach(step => { document.getElementById(`list-week-${step}`).disabled = this.listWeek >= today; });
    return true;
  },

  moveListWeek(step) {
    const today = weekOf(dayKey(new Date())).start;
    const monday = parseDay(this.listWeek);
    monday.setDate(monday.getDate() + (step === 'prev' ? -7 : 7));
    this.listWeek = step === 'today' || dayKey(monday) > today ? today : dayKey(monday);
    this.render();
    this.drawChart();
  },

  // Lista z wybranego okresu, od najnowszego. rows: gotowe wpisy, bo zmiana liczy się także od pomiaru sprzed okresu.
  renderEntryList(id, sorted, rows) {
    const shown = new Set(this.getFilteredEntries(sorted));
    document.getElementById(id).innerHTML = rows.filter((_, i) => shown.has(sorted[i])).reverse().join('')
      || (sorted.length ? `<p class="field-hint">Brak pomiarów w tym ${this.currentChartRange === 'week' ? 'tygodniu' : 'okresie'}.</p>` : '');
  },

  render() {
    this.renderWeights();
    this.renderCircumferences();
    this.renderNotes();
    renderReminders(); // send-reminder.js
  },

  renderWeekStatus(elementId, list) {
    const today = dayKey(new Date());
    const last = this.entriesInWeek(list, today).pop();
    const latest = byDate(list).pop();
    const due = !latest || daysBetween(latest.date, today) >= MEASURE_EVERY_DAYS; // ta sama zasada co na stronie głównej
    const element = document.getElementById(elementId);
    element.hidden = false;
    if (isUnmeasuredWeek(weekOf(today).start, this.notes, [...this.weights, ...this.circumferences])) {
      element.classList.add('is-done');
      element.textContent = `✓ Zaznaczony brak pomiarów, ${dietWeekName(today, 'tydzień')}.`;
      return;
    }
    element.classList.toggle('is-done', !due);
    element.hidden = due && Boolean(latest); // o tym przypomina już pasek na górze strony
    element.textContent = last
      ? `✓ Pomiar jest zapisany, ${dietWeekName(today, 'tydzień')}: ${this.formatDate(last.date)}.`
      : due
        ? `Czas na pomiar, ${dietWeekName(today, 'tydzień')}.${latest ? ` Ostatni: ${this.formatDate(latest.date)}.` : ''}`
        : `Ostatni pomiar: ${this.formatDate(latest.date)}. Następny wypada tydzień po nim.`;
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
    return !existing || confirm(`${dietWeekName(date)} ma już pomiar: ${this.formatDate(existing.date)}${describe(existing)}.\n\nZapisać kolejny? Poprzedni zostanie w historii.`);
  },

  sinceStart(list) {
    const start = this.startDate();
    return byDate(list).filter(item => !start || item.date >= start);
  },

  // Dwa porównania ostatniego pomiaru z listy od startu: z pierwszym (tydzień 0) i z ostatnim z wcześniejszego tygodnia.
  // Gdy to ten sam pomiar, zostaje tylko pierwsze. Nazwa mówi, z którego tygodnia jest pomiar, także po przerwie.
  comparisons(sorted) {
    if (sorted.length < 2) return [];
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const previous = sorted.filter(item => item.date < weekOf(last.date).start).pop();
    return [first, ...(previous && previous !== first ? [previous] : [])].map(entry => ({ entry, name: weekTitle(entry.date, 'od tygodnia') }));
  },

  toggleStart(date) {
    if (this.startLocked(date)) return;
    const { startDate, ...profile } = readProfile() || {};
    const chosen = startDate !== date;
    if (!confirmSentChange(startDate || date, date)) return this.render(); // od startu liczą się tygodnie w raporcie
    saveProfile(cleanProfile(chosen ? { ...profile, startDate: date } : profile));
    this.refresh();
    this.showMessage(chosen
      ? `Start pomiarów: ${this.formatDate(date)}. Od tego dnia liczą się zmiany i tabela dla dietetyka.`
      : 'Zmiany liczą się znowu od najstarszego pomiaru.', 'success');
  },

  formatWeekAndDate(date) {
    return `<span class="week-name">${dietWeekName(date)}</span> ${dayNameHtml(date)}`;
  },

  renderWeights() {
    this.renderWeekStatus('weight-week-status', this.weights);
    const sorted = byDate(this.weights);
    this.renderEntryList('weight-list', sorted, sorted.map((w, i) => this.renderEntry(w.id, 'Weight', `
      <div class="measurement-date">${this.formatWeekAndDate(w.date)}</div>
      <div class="measurement-value">${formatKg(w.value)} kg${i ? ` ${this.toned(w.value - sorted[i - 1].value, 'kg', `(${formatChange(w.value - sorted[i - 1].value)} ${sinceText(sorted[i - 1].date, w.date)})`)}` : ''}</div>
      ${w.note ? `<div class="measurement-meta">${this.escapeHtml(w.note)}</div>` : ''}
    `, w.date)));
  },

  renderCircumferences() {
    this.renderWeekStatus('circumference-week-status', this.circumferences);
    const sorted = byDate(this.circumferences);
    const previous = {}; // ostatnia znana wartość każdego obwodu, bo nie każdy pomiar ma wszystkie
    this.renderEntryList('circumference-list', sorted, sorted.map(c => {
      const values = Object.entries(CIRCUMFERENCE_LABELS).filter(([field]) => c[field]).map(([field, label]) => {
        const before = previous[field];
        const change = before ? c[field] - before[field] : 0;
        const difference = formatDifference(change);
        previous[field] = c;
        return { text: `${label}: ${formatKg(c[field])} cm`, since: before && sinceText(before.date, c.date), change: difference && (since => this.toned(change, 'cm', `(${difference}${since})`)) };
      });
      // Zwykle wszystkie obwody porównuje się z tym samym pomiarem, więc wystarczy napisać to raz.
      const bases = [...new Set(values.filter(value => value.change).map(value => value.since))];
      const texts = values.map(({ text, since, change }) => `${text}${change ? ` ${change(bases.length > 1 ? ` ${since}` : '')}` : ''}`);
      return this.renderEntry(c.id, 'Circumference', `
        <div class="measurement-date">${this.formatWeekAndDate(c.date)}</div>
        <div class="measurement-value measurement-text">${texts.map((text, i) => `<span class="keep-together">${text}${i < texts.length - 1 ? ' •' : ''}</span>`).join(' ')}${bases.length === 1 ? `<span class="measurement-meta"> (w nawiasach zmiana ${bases[0]})</span>` : ''}</div>
      `, c.date);
    }));
    this.renderCircumferenceMetrics(this.sinceStart(this.circumferences));
  },

  toneOf(value, kind) {
    return goalTone(value, kind, { ...readProfile(), weight: byDate(this.weights).pop()?.value });
  },

  // Zmiana w tekście. Znak albo słowo zostaje, więc kolor to tylko dodatek.
  toned(value, kind, text) {
    const tone = this.toneOf(value, kind);
    return tone ? `<span class="tone-${tone}">${text}</span>` : text;
  },

  // Etykieta ze zmianą. Strzałka pokazuje kierunek także bez koloru.
  changeBadge(value, kind) {
    const direction = isNoise(value, TONE_LIMITS[kind]) ? 'same' : value < 0 ? 'down' : 'up';
    const tone = this.toneOf(value, kind);
    return `<span class="change-badge is-${direction} ${tone && `is-${tone}`}">${describeCm(value, TONE_LIMITS[kind])}</span>`;
  },

  // Dwie linie kafelków: zmiana od tygodnia 0 i od poprzedniego tygodnia z pomiarem. W każdej najpierw wszystkie obwody razem.
  // Obwód, którego nie mierzono w tygodniu z nagłówka, ma przy porównaniu własny numer tygodnia.
  renderCircumferenceMetrics(sorted) {
    const latest = sorted[sorted.length - 1];
    const compared = this.comparisons(sorted);
    const tile = (label, value, content) => `
          <div class="metric-tile">
            <span class="metric-label">${label}</span>
            ${value ? `<span class="metric-value">${value}</span>` : ''}
            ${content}
          </div>`;
    const line = (title, name, tiles) => !tiles ? '' : `
        <h3 class="compare-title">${title} <span class="week-name">${name}</span></h3>
        <div class="metrics-row compare-row" role="group" aria-label="${title}" tabindex="0">${tiles}
        </div>`;
    const fields = Object.entries(CIRCUMFERENCE_LABELS).map(([field, label]) => ({ field, label, entries: sorted.filter(c => c[field]) })).filter(({ entries }) => entries.length);
    const row = ({ entry: base }, index) => {
      const total = circumferenceDifference(latest, base);
      return (total === null ? '' : tile('Razem', '', `${this.changeBadge(total, 'cmTotal')}<span class="metric-sub">suma obwodów</span>`))
        + fields.map(({ field, label, entries }) => {
          const last = entries[entries.length - 1];
          const known = this.comparisons(entries);
          const own = (known[index] || known[0])?.entry;
          if (!own) return index ? '' : tile(label, `${formatKg(last[field])} cm`, '<span class="metric-sub">jeden pomiar</span>');
          const same = weekOf(own.date).start === weekOf(base.date).start && last === latest;
          return tile(label, `${formatKg(last[field])} cm`, `${this.changeBadge(last[field] - own[field], 'cm')}<span class="metric-sub">było ${formatKg(own[field])} cm${same ? '' : ` (${this.weekShort(own.date)}, teraz ${this.weekShort(last.date)})`}</span>`);
        }).join('');
    };
    document.getElementById('circumference-metrics').innerHTML = compared.length
      ? compared.map((comparison, index) => line(index ? 'Zmiana od poprzedniego pomiaru' : 'Zmiana od początku', weekTitle(comparison.entry.date), row(comparison, index))).join('')
      : latest ? line('Aktualne obwody', weekTitle(latest.date), fields.map(({ field, label }) => tile(label, `${formatKg(latest[field])} cm`, '<span class="metric-sub">jeden pomiar</span>')).join('')) : '';
  },

  weekShort: date => dietWeekNumber(date) === null ? parseDay(date).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' }) : `tydz. ${dietWeekNumber(date)}`,

  // Wpis dotyczy całego tygodnia. Lista: ten tydzień i wcześniejsze, najdalej do tygodnia 0, a także tydzień poprawianego wpisu, jeśli jest spoza niej.
  fillNoteWeeks(date = dayKey(new Date())) {
    const current = weekOf(dayKey(new Date())).start;
    const chosen = weekOf(date).start;
    const monday = parseDay(current);
    const weeks = new Set([chosen]);
    for (let i = 0; i < NOTE_WEEKS && dayKey(monday) >= (dietStartWeek() || ''); i++) {
      weeks.add(dayKey(monday));
      monday.setDate(monday.getDate() - 7);
    }
    const select = document.getElementById('note-date');
    select.replaceChildren(...[...weeks].sort().reverse().map(week => new Option(`${dietWeekName(week)}`, week)));
    select.value = chosen;
  },

  showNoteWeek() {
    const date = document.getElementById('note-date').value;
    // Jeden wpis na tydzień: zapisany można tylko poprawić, więc pola i „Zapisz” są nieaktywne.
    const isTaken = Boolean(this.weekNote());
    document.getElementById('note-existing').hidden = !isTaken;
    document.querySelectorAll('#note-text, #note-tags input, #note-other, #note-save').forEach(field => { field.disabled = isTaken; });
    // Dwa najczęstsze tygodnie są pod ręką, wcześniejsze zostają na liście. Tygodnia sprzed startu pomiarów nie ma.
    const monday = weekOf(dayKey(new Date())).start;
    const options = [...document.getElementById('note-date').options].map(option => option.value);
    document.getElementById('note-weeks').innerHTML = [['Ten tydzień', monday], ['Poprzedni tydzień', daysAgo(parseDay(monday), 7)]]
      .filter(([, week]) => options.includes(week))
      .map(([label, week]) => `<button type="button" class="chart-filter-btn ${week === date ? 'is-active' : ''}" aria-pressed="${week === date}" data-click="app.chooseNoteWeek('${week}')">${label}</button>`).join('');
  },

  // Zapisany wpis z wybranego tygodnia, inny niż ten, który się właśnie poprawia.
  weekNote() {
    const date = document.getElementById('note-date').value;
    return isDay(date) ? this.notes.find(note => note.id !== this.editedNoteId && isInWeek(note, weekOf(date).start)) : undefined;
  },

  editWeekNote() {
    this.editNote(this.weekNote()?.id);
  },

  chooseNoteWeek(week) {
    document.getElementById('note-date').value = week;
    this.showNoteWeek();
  },

  showNoteOther() {
    document.getElementById('note-other').classList.toggle('hidden', !document.getElementById('note-other-check').checked);
  },

  // Wypełnia formularz wpisem albo czyści go, gdy entry jest puste.
  fillNoteForm(entry = {}) {
    document.getElementById('note-text').value = entry.text || '';
    this.noteTagInputs().forEach(input => {
      input.checked = Boolean(entry.tags?.includes(input.value));
      // „Brak pomiarów” zaznacza się w oknie pomiaru. Tu jest tylko po to, żeby dało się go zdjąć.
      if (input.value === 'nomeasure') input.closest('label').hidden = !input.checked;
    });
    document.getElementById('note-other-check').checked = Boolean(entry.other);
    document.getElementById('note-other').value = entry.other || '';
    this.showNoteOther();
    this.showNoteWeek();
  },

  renderNotes() {
    this.showNoteWeek();
    const list = document.getElementById('notes-list');
    const sorted = [...this.notes].sort((a, b) => new Date(b.date) - new Date(a.date));

    list.innerHTML = sorted.map(n => this.renderEntry(n.id, 'Note', `
      <div class="measurement-date"><span class="week-name">${dietWeekName(n.date)}</span></div>
      ${n.text ? `<div class="measurement-value measurement-text">${this.escapeHtml(n.text)}</div>` : ''}
      ${noteEvents(n).length ? `<div class="measurement-value note-events">Wydarzenia tygodnia:<ul>${noteEvents(n).map(event => `<li>${this.escapeHtml(event)}</li>`).join('')}</ul></div>` : ''}
    `)).join('');
  },

  switchTab(tab) {
    this.currentTab = tab;
    document.querySelectorAll('.tab-content').forEach(e => e.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(e => e.classList.remove('active'));
    document.getElementById(tab + '-tab').classList.add('active');
    document.querySelector(`[data-click="app.switchTab('${tab}')"]`).classList.add('active');
    if (tab === 'weight' || tab === 'circumference') {
      document.getElementById(`${tab}-chart-slot`).append(document.getElementById('chart-block'));
      this.showSeries(tab === 'weight' ? 'weight' : this.circumferenceSeries);
    }
    this.renderCalories();
  },

  showWeightDialog(id) {
    this.openEntryDialog('weight', this.weights.find(w => w.id === id), ['Nowy pomiar wagi', 'Popraw pomiar wagi']);
    this.showEntryWeek('weight');
  },

  // Pod datą: który to tydzień diety. Tydzień oznaczony wcześniej jako „Brak pomiarów” ma to od razu zaznaczone.
  showEntryWeek(kind) {
    const date = document.getElementById(`${kind}-date`).value;
    document.getElementById(`${kind}-week`).textContent = isDay(date) ? dietWeekName(date) : '';
    document.getElementById(`${kind}-skip-row`).hidden = Boolean(this.editedId);
    const skip = document.getElementById(`${kind}-skip`);
    const marked = !this.editedId && isDay(date) && isUnmeasuredWeek(weekOf(date).start, this.notes, [...this.weights, ...this.circumferences]);
    if (marked || this.skipFromNote) {
      const tags = marked ? this.skipNote(date).tags : [];
      skip.checked = marked;
      this.skipReasons(kind).forEach(input => { input.checked = tags.includes(input.value); });
    }
    this.skipFromNote = marked;
    this.showSkipFields(kind);
  },

  showSkipFields(kind) {
    const skipped = document.getElementById(`${kind}-skip`).checked;
    const fields = document.getElementById(`${kind}-fields`);
    fields.hidden = fields.disabled = skipped; // wyłączone, żeby wymagane pola nie blokowały zapisu
    document.getElementById(`${kind}-reasons`).hidden = !skipped;
    document.getElementById(`${kind}-dialog-feedback`).textContent = '';
  },

  skipReasons(kind) {
    return [...document.querySelectorAll(`#${kind}-reasons input`)];
  },

  // Wpis tygodnia, w którym jest albo ma się znaleźć „Brak pomiarów”.
  skipNote(date) {
    const notes = this.notes.filter(note => isInWeek(note, weekOf(date).start));
    return notes.find(note => note.tags?.includes('nomeasure')) || notes[0];
  },

  saveSkippedWeek(kind) {
    const date = document.getElementById(`${kind}-date`).value;
    const week = weekOf(date).start;
    const start = dietStartWeek();
    const problem = [...this.weights, ...this.circumferences].some(item => isInWeek(item, week)) ? 'W tym tygodniu jest zapisany pomiar. Odznacz „Brak pomiarów”.'
      : start && week < start ? 'To tydzień sprzed początku diety. Wybierz późniejszą datę.' : '';
    if (problem) {
      document.getElementById(`${kind}-dialog-feedback`).textContent = problem;
      return;
    }
    if (!confirmSentChange(week)) return;
    let note = this.skipNote(date);
    if (!note) this.notes.push(note = { id: this.newId('n'), date: week, text: '', tags: [], other: '' });
    const reasons = this.skipReasons(kind).filter(input => input.checked).map(input => input.value);
    note.tags = ['nomeasure', ...(note.tags || []).filter(tag => tag !== 'nomeasure' && !SKIP_REASONS.includes(tag)), ...reasons];
    // Ten sam wpis otwarty do poprawy w Samopoczuciu nie może potem cofnąć zaznaczenia.
    if (this.editedNoteId === note.id) {
      this.noteTagInputs().filter(input => ['nomeasure', ...SKIP_REASONS].includes(input.value)).forEach(input => {
        input.checked = note.tags.includes(input.value);
        if (input.value === 'nomeasure') input.closest('label').hidden = false;
      });
    }
    this.saveData();
    this.refresh();
    this.finishMeasurement(kind, date, `Zapisano brak pomiarów, ${dietWeekName(date, 'tydzień')}`);
  },

  // Jest pomiar, więc „Brak pomiarów” w tym tygodniu przestaje być prawdą. Reszta wpisu zostaje.
  clearSkippedWeek(date) {
    this.notes = this.notes.filter(note => {
      if (!note.tags?.includes('nomeasure') || !isInWeek(note, weekOf(date).start)) return true;
      note.tags = note.tags.filter(tag => tag !== 'nomeasure');
      return note.text || note.other || note.tags.length;
    });
  },

  saveWeight(event) {
    event.preventDefault();
    if (document.getElementById('weight-skip').checked) return this.saveSkippedWeek('weight');

    const weight = {
      id: this.newId('w'),
      date: document.getElementById('weight-date').value,
      value: parseFloat(document.getElementById('weight-value').value),
      note: document.getElementById('weight-note').value
    };

    if (!confirmSentChange(weight.date, this.weights.find(w => w.id === this.editedId)?.date)) return;
    if (!this.confirmPlausible(weight.date, [{ label: 'Waga', value: weight.value, unit: 'kg', entries: this.weights }])) return;
    if (!this.confirmSameWeek(this.weights, weight.date, w => `, ${formatKg(w.value)} kg`)) return;
    this.storeEntry(this.weights, weight);
    this.clearSkippedWeek(weight.date);
    if (!this.getFilteredEntries(this.weights).some(w => w.date === weight.date)) this.updateChartRange('all');
    this.saveData();
    this.refresh();
    this.finishMeasurement('weight', weight.date, 'Pomiar zapisany');
  },

  deleteWeight(id) {
    if (confirmDelete('Usunąć pomiar?', this.weights.find(w => w.id === id)?.date)) {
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
    this.showEntryWeek('circumference');
  },

  saveCircumference(event) {
    event.preventDefault();
    if (document.getElementById('circumference-skip').checked) return this.saveSkippedWeek('circumference');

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
    if (!confirmSentChange(circ.date, edited?.date)) return;
    if (!this.confirmPlausible(circ.date, Object.entries(CIRCUMFERENCE_LABELS).filter(([field]) => circ[field]).map(([field, label]) => ({ label, value: circ[field], unit: 'cm', entries: this.seriesEntries(field) })))) return;
    if (!this.confirmSameWeek(this.circumferences, circ.date, () => '')) return;
    this.storeEntry(this.circumferences, circ);
    this.clearSkippedWeek(circ.date);
    this.saveData();
    this.render();
    this.finishMeasurement('circumference', circ.date, 'Pomiary zapisane');
  },

  deleteCircumference(id) {
    if (confirmDelete('Usunąć pomiar?', this.circumferences.find(c => c.id === id)?.date)) {
      this.circumferences = this.circumferences.filter(c => c.id !== id);
      this.saveData();
      this.render();
    }
  },

  noteTagInputs() {
    return [...document.querySelectorAll('#note-tags input[value]')];
  },

  editNote(id) {
    const note = this.notes.find(n => n.id === id);
    const text = document.getElementById('note-text');
    if (!note || (text.value.trim() && !this.editedNoteId && !confirm('W polu jest niezapisany tekst. Porzucić go?'))) return;
    this.editedNoteId = id;
    this.fillNoteWeeks(note.date);
    this.fillNoteForm(note);
    document.getElementById('note-save').textContent = 'Zapisz zmiany';
    document.getElementById('note-cancel').classList.remove('hidden');
    text.focus();
  },

  resetNoteForm() {
    this.editedNoteId = null;
    this.fillNoteWeeks();
    this.fillNoteForm();
    document.getElementById('note-save').textContent = 'Zapisz';
    document.getElementById('note-cancel').classList.add('hidden');
  },

  saveNote() {
    const week = document.getElementById('note-date').value;
    const text = document.getElementById('note-text').value.trim();

    const tags = this.noteTagInputs().filter(input => input.checked).map(input => input.value);
    const hasOther = document.getElementById('note-other-check').checked;
    const other = hasOther ? document.getElementById('note-other').value.trim().slice(0, NOTE_OTHER_LENGTH) : '';

    if (hasOther && !other) {
      this.showMessage('Wpisz krótko, co wystąpiło, albo odznacz „Inne”', 'error');
      document.getElementById('note-other').focus();
      return;
    }
    if (!text && !tags.length && !other) {
      this.showMessage('Napisz coś albo zaznacz, co wystąpiło', 'error');
      return;
    }

    if (tags.includes('nomeasure') && [...this.weights, ...this.circumferences].some(item => isInWeek(item, week))) {
      this.showMessage('W tym tygodniu jest zapisany pomiar. Odznacz „Brak pomiarów”.', 'error');
      return;
    }

    const edited = this.notes.find(n => n.id === this.editedNoteId);
    if (!confirmSentChange(week, edited?.date)) return;
    const sameWeek = Boolean(edited) && weekOf(edited.date).start === week;
    const date = sameWeek ? edited.date : week;
    const existing = this.notes.find(n => n !== edited && isInWeek(n, week));
    if (existing) { // jeden wpis na tydzień: drugi go uzupełnia
      joinNotes(existing, { text, tags, other });
      this.notes = this.notes.filter(n => n !== edited);
    } else if (edited) {
      Object.assign(edited, { date, text, tags, other });
    } else {
      this.notes.push({ id: this.newId('n'), date, text, tags, other });
    }

    this.saveData();
    this.render();
    this.resetNoteForm();
    this.showMessage(existing ? `Uzupełniono wpis: ${dietWeekName(week, 'tydzień')}` : 'Zapisano', 'success');
  },

  deleteNote(id) {
    if (confirmDelete('Usunąć ten wpis?', this.notes.find(n => n.id === id)?.date)) {
      this.notes = this.notes.filter(n => n.id !== id);
      if (this.editedNoteId === id) this.resetNoteForm();
      this.saveData();
      this.render();
    }
  },

  updateMetrics() {
    if (this.weights.length === 0) {
      document.getElementById('last-weight').textContent = '--';
      document.getElementById('min-weight').textContent = '--';
      document.getElementById('min-weight-since').textContent = '--';
      this.renderWeightChange('total', null);
      this.renderWeightChange('recent', null);
      document.getElementById('measurement-count').textContent = '0';
      document.getElementById('measurement-span').textContent = '--';
      return;
    }

    const sorted = byDate(this.weights);
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    const [total, recent] = this.comparisons(this.sinceStart(this.weights));
    const counted = this.sinceStart(this.weights);
    const min = (counted.length ? counted : sorted).reduce((a, b) => a.value < b.value ? a : b);

    document.getElementById('last-weight').textContent = `${formatKg(last.value)} kg`;
    document.getElementById('min-weight').textContent = `${formatKg(min.value)} kg`;
    document.getElementById('min-weight-since').textContent = weekTitle((counted[0] || first).date, 'od tygodnia');

    this.renderWeightChange('total', total, last);
    this.renderWeightChange('recent', recent, last);
    document.getElementById('measurement-count').textContent = this.weights.length;
    document.getElementById('measurement-span').textContent = `od ${this.formatDate(first.date)}`;
  },

  // Kafelek zmiany wagi: 'total' = do tygodnia 0, 'recent' = do poprzedniego tygodnia. Bez drugiego porównania nie ma drugiego kafelka.
  renderWeightChange(id, comparison, last) {
    const change = comparison ? last.value - comparison.entry.value : null;
    document.getElementById(`${id}-change-label`).textContent = comparison ? lossTitle(change, 'wagi') : 'Zmiana wagi';
    document.getElementById(`${id}-change`).innerHTML = comparison ? this.toned(change, 'kg', `${formatKg(Math.abs(change))} kg`) : '--';
    document.getElementById(`${id}-change-since`).textContent = comparison ? comparison.name : 'od drugiego pomiaru';
    if (id === 'recent') document.getElementById('recent-change-tile').hidden = !comparison;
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
      this.showEntryWeek(kind);
      document.getElementById(`${kind}-dialog-feedback`).textContent = `✓ Zapisano: ${this.formatDate(date)}. Podaj kolejną datę.`;
      document.getElementById(`${kind}-date`).focus();
      return;
    }
    this.closeDialog(`${kind}-dialog`);
    this.showMessage(message, 'success');
  }
};
