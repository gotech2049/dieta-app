// Zakładka „Kalorie” w Pomiarach: raport z odhaczonych posiłków (planer) i spalonych kalorii. Niczego nie zapisuje.
// Kalorie treningów są ze Stravy, więc widać je tylko tutaj: nie trafiają do kopii, synchronizacji ani do dietetyka.

const CALORIE_WEEK_KEYS = { draft: 'planner_premium_weekly_draft_v1', archive: 'planner_premium_weekly_archive_v1' }; // te same co w app.js
const DAILY_ACTIVITY = 1.2; // zwykły dzień bez treningu: spoczynkowe zużycie energii + 20%
const CALORIE_MIN_MEALS = 3; // dzień z krótszym planem to raczej niepełny zapis
const CALORIE_MIN_DAYS = 3; // tyle pełnych dni z ostatnich siedmiu potrzeba do średniej i porady
const CALORIE_DAYS = 7; // tydzień bilansu; pojedynczy dzień też najwyżej tyle wstecz
const CALORIE_MAX_WEEKS = 26;
const CALORIE_OLD_WEIGHT = 21; // dni
const CALORIE_EVEN = 50;
const BURNED_HINT = 'Zwykły dzień (z wieku, wzrostu i wagi) plus treningi ze Stravy.';
const CALORIE_RANGES = { day: 'Dzień', week: 'Tydzień' };

const addDays = (day, count) => {
  const date = parseDay(day);
  date.setDate(date.getDate() + count);
  return dayKey(date);
};
const formatKcal = value => `${Math.round(value)} kcal`;
const formatBalance = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))} kcal`;
// Mała różnica mieści się w błędzie szacunku.
const describeBalance = value => Math.abs(value) < CALORIE_EVEN ? 'równowaga' : value < 0 ? 'deficyt' : 'nadwyżka';
const average = (list, field) => list.reduce((sum, item) => sum + item[field], 0) / list.length;

// Wzór Mifflina-St Jeora. Bez podanej płci bierze środek między wzorami (do 85 kcal różnicy). null, gdy brakuje danych.
const SEX_PART = { female: -161, male: 5 };
function restingCalories(profile, weight, day) {
  if (!profile?.birthDate || !profile.height || !weight) return null;
  return 10 * weight + 6.25 * profile.height - 5 * ageOn(profile.birthDate, day) + (SEX_PART[profile.sex] ?? -78);
}

// Kolejne dni od dzisiaj wstecz. weeks: szkic i historia planera, trainings: scalone treningi ze Stravy.
// full = dzień się skończył, każdy zaplanowany posiłek jest odhaczony albo pominięty, a wszystko, co zjedzone (także spoza planu), ma kalorie.
function calorieDays({ weeks, trainings, weights, profile, today = dayKey(new Date()), count }) {
  const byStart = new Map(weeks.filter(week => isDay(week?.startDate)).map(week => [week.startDate, week]));
  const sorted = byDate(weights);
  return Array.from({ length: count }, (_, back) => {
    const date = addDays(today, -back);
    const week = byStart.get(weekOf(date).start);
    const day = DAYS[(parseDay(date).getDay() + 6) % 7];
    const meals = Object.entries(week?.meals?.[day] || {}).filter(([meal, recipe]) => recipe && !isMealReplaced(week.extras?.[day], meal))
      .map(([meal, recipe]) => ({ recipe: applySwaps(recipe, week.swaps?.[day]?.[meal]), factor: getPortion(week.portions, day, meal), eaten: Boolean(week.eaten?.[day]?.[meal]), skipped: Boolean(week.skipped?.[day]?.[meal]) }));
    const extras = sumExtras(week?.extras?.[day]);
    // Tak jak w planerze: cały plan dnia, razem z daniami, które coś zastąpiło.
    const plan = Object.fromEntries(Object.entries(week?.meals?.[day] || {}).filter(([, recipe]) => recipe).map(([meal, recipe]) => [meal, applySwaps(recipe, week.swaps?.[day]?.[meal])]));
    const planCalories = summarizeDay(plan, {}, week?.portions?.[day]).planned.calories;
    const ticked = meals.filter(meal => meal.eaten);
    const skipped = meals.filter(meal => meal.skipped && !meal.eaten).length;
    const entries = meals.length + extras.count;
    const unknown = ticked.filter(meal => !(Number(meal.recipe.calories) > 0)).length + extras.unknown;
    const eaten = Math.round(ticked.reduce((sum, meal) => sum + recipeNutrition(meal.recipe, meal.factor).calories, extras.calories));
    const weight = (sorted.filter(item => item.date <= date).pop() || sorted[0])?.value;
    const resting = restingCalories(profile, weight, date);
    const base = resting === null ? null : Math.round(resting * DAILY_ACTIVITY / 10) * 10;
    const done = trainings.filter(item => item.date === date);
    const training = done.reduce((sum, item) => sum + item.calories, 0);
    const burned = base === null ? null : base + training;
    return {
      date, planCalories, planned: entries, ticked: ticked.length + extras.eaten, skipped, extras, entries, unknown, eaten, resting, base, training, burned,
      trainingUnknown: done.filter(item => !item.calories).length,
      balance: burned === null ? null : eaten - burned,
      full: back > 0 && entries >= CALORIE_MIN_MEALS && ticked.length + extras.eaten + skipped === entries && eaten > 0 && !unknown
    };
  });
}

// Porady do średniej z tygodnia. Najpierw zdrowie, potem cel. Porady do jednego dnia nie ma, jest tylko kolor bilansu.
const CALORIE_ADVICE = {
  underweight: () => ['Jesz mniej, niż zużywasz, a waga jest poniżej zakresu uznawanego za prawidłowy. Porozmawiaj z dietetykiem lub lekarzem, zanim to potrwa dłużej.'],
  tooLittle: () => ['Średnio jesz mniej, niż organizm zużywa w spoczynku. Jeśli odhaczasz wszystko, co jesz, to za mało na dłużej. Omów to z dietetykiem.'],
  bigDeficit: () => ['Deficyt jest duży: ponad ćwierć tego, co zużywasz. Łagodniejsze tempo łatwiej utrzymać i lepiej chroni mięśnie. Zapytaj dietetyka, czy nie jeść trochę więcej, zwłaszcza w dni z treningiem.'],
  noGoal: ({ balance }) => [`Średni bilans to ${balance} dziennie. Wybierz cel w „Moich danych”, a porada będzie do niego dopasowana.`],
  lossGood: ({ balance }) => [
    `Średnio ${balance} dziennie. To umiarkowany deficyt, który pasuje do redukcji. Nie trzeba go zwiększać.`,
    `Bilans ${balance} dziennie wspiera spokojne chudnięcie. Trzymaj ten rytm i nie pomijaj posiłków po treningu.`,
    `Deficyt jest w rozsądnych granicach: ${balance} dziennie. Teraz liczy się regularność, a nie mniejsze porcje.`
  ],
  lossEven: () => [
    'Jesz mniej więcej tyle, ile zużywasz, więc waga może stać w miejscu. Dodatkowy spacer kilka razy w tygodniu to łagodny sposób na zmianę.',
    'Bilans jest blisko zera. Do redukcji potrzebny jest niewielki deficyt. Sprawdź porcje dodatków: oleju, orzechów, sosów.'
  ],
  lossUp: ({ balance }) => [
    `W tym tygodniu średnio ${balance} dziennie, czyli więcej, niż zużywasz. Jeden taki tydzień niczego nie przekreśla. Wróć do planu od najbliższego posiłku.`,
    `Bilans jest na plusie: ${balance} dziennie. Zobacz niżej, które dni najbardziej go podniosły, i zacznij od jednej małej zmiany.`
  ],
  maintainGood: () => [
    'Jesz mniej więcej tyle, ile zużywasz. Dokładnie tak wygląda utrzymanie wagi.',
    'Bilans jest blisko równowagi, zgodnie z celem. Nic nie trzeba zmieniać.'
  ],
  maintainDown: ({ balance }) => [`Średnio ${balance} dziennie. Przy utrzymaniu wagi to trochę za mało. Dodaj małą przekąskę, najlepiej w dni z treningiem.`],
  maintainUp: ({ balance }) => [`Średnio ${balance} dziennie. Jeśli potrwa to kilka tygodni, waga może zacząć rosnąć. Zerknij na porcje albo dodaj spacer.`],
  gainGood: ({ balance }) => [`Średnio ${balance} dziennie. Umiarkowana nadwyżka pasuje do budowania masy, zwłaszcza razem z treningiem siłowym.`],
  gainLow: () => ['Do budowania masy potrzebna jest niewielka nadwyżka, a na razie jej brakuje. Pomoże większa porcja albo dodatkowa przekąska po treningu.'],
  gainHigh: ({ balance }) => [`Średnio ${balance} dziennie to spora nadwyżka. Mniejsza zwykle wystarcza, a przybywa wtedy mniej tkanki tłuszczowej.`]
};

// Kolor wynika z tej samej oceny co porada, więc zawsze się zgadzają. Bez celu nie ma koloru, chyba że jedzenia jest za mało.
const CALORIE_GOOD = ['lossGood', 'maintainGood', 'gainGood'];
const calorieTone = kind => CALORIE_GOOD.includes(kind) ? 'good' : kind === 'noGoal' ? '' : 'watch';

// Ocena pełnych dni z policzonym bilansem: tygodnia albo jednego dnia.
function calorieKind({ days, profile, weight }) {
  const eaten = average(days, 'eaten');
  const burned = average(days, 'burned');
  const ratio = (eaten - burned) / burned;
  const { goal, height } = profile;
  return ratio < -0.05 && weight / (height / 100) ** 2 < 18.5 ? 'underweight'
    : eaten < average(days, 'resting') ? 'tooLittle'
    : ratio < -0.25 ? 'bigDeficit'
    : !goal ? 'noGoal'
    : goal === 'loss' ? (ratio <= -0.05 ? 'lossGood' : ratio < 0.05 ? 'lossEven' : 'lossUp')
    : goal === 'maintain' ? (ratio < -0.1 ? 'maintainDown' : ratio > 0.1 ? 'maintainUp' : 'maintainGood')
    : ratio < 0.05 ? 'gainLow' : ratio > 0.2 ? 'gainHigh' : 'gainGood';
}

// days: pełne dni z ostatniego tygodnia.
function calorieAdvice({ days, profile, weight, today = dayKey(new Date()) }) {
  const kind = calorieKind({ days, profile, weight });
  const versions = CALORIE_ADVICE[kind]({ balance: formatBalance(average(days, 'eaten') - average(days, 'burned')) });
  const week = Math.round(parseDay(weekOf(today).start) / (7 * 86400000));
  return { kind, text: versions[week % versions.length] };
}

// Punkty wykresu: pełne dni od najstarszego.
const caloriePoints = days => days.filter(day => day.full).reverse()
  .map(({ date, eaten, burned, balance }) => ({ date, eaten, burned, balance, label: app.formatDate(date) }));

// Dlaczego dzień nie jest pełny albo pusty tekst.
const calorieReason = day => !day.entries ? 'brak posiłków w planie'
  : day.unknown ? 'jeden z posiłków nie ma podanych kalorii'
  : day.ticked + day.skipped < day.planned ? `odhaczone posiłki: ${day.ticked} z ${day.planned}`
  : !day.eaten ? 'nic nie jest odhaczone'
  : day.entries < CALORIE_MIN_MEALS ? `zapisane tylko ${day.entries === 1 ? '1 posiłek' : `${day.entries} posiłki`}` : '';

Object.assign(app, {
  calorieRange: 'day',
  calorieDay: 0, // ile dni temu, 0 = dzisiaj
  calorieWeek: 0, // które 7 dni wstecz, 0 = ostatnie, bez dzisiejszego
  caloriePoints: [],

  readCalorieDays(count) {
    const read = key => {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
    };
    const archive = read(CALORIE_WEEK_KEYS.archive);
    const copy = strava.read();
    const weeks = [...(Array.isArray(archive) ? archive : []), read(CALORIE_WEEK_KEYS.draft)]; // szkic jest nowszy niż historia
    const saved = weeks.map(week => week?.startDate).filter(isDay).sort()[0];
    const oldest = saved && [saved, dietStartWeek() || ''].sort()[1]; // nie wcześniej niż tydzień 0
    return {
      hasStrava: Boolean(copy),
      lastWeek: oldest ? Math.min(CALORIE_MAX_WEEKS, Math.max(0, Math.floor((daysBetween(oldest, dayKey(new Date())) - 1) / CALORIE_DAYS))) : 0,
      days: calorieDays({
        weeks,
        trainings: copy ? mergeStravaDuplicates(copy.activities) : [],
        weights: this.weights, profile: readProfile(), count
      })
    };
  },

  renderCalories() {
    if (this.currentTab !== 'calories') return; // liczone dopiero po otwarciu zakładki
    const isWeek = this.calorieRange === 'week';
    const back = isWeek ? CALORIE_DAYS * this.calorieWeek : 0;
    const { days, hasStrava, lastWeek } = this.readCalorieDays(back + CALORIE_DAYS + 1);
    if (isWeek && this.calorieWeek > lastWeek) { // planu z tamtych tygodni już nie ma, np. po synchronizacji
      this.calorieWeek = lastWeek;
      return this.renderCalories();
    }
    const recent = days.slice(back + 1); // wybrane 7 dni, od najnowszego
    const full = recent.filter(day => day.full);
    const enough = full.length >= CALORIE_MIN_DAYS;
    const hasBurned = days[0].burned !== null;
    // hint: krótkie wyjaśnienie po najechaniu, dotknięciu albo przejściu klawiszem Tab.
    const tile = (label, value, text, hint) => `
      <div class="metric-tile ${hint ? 'has-hint' : ''}" ${hint ? 'tabindex="0" role="group" aria-describedby="burned-hint"' : ''}>
        <span class="metric-label">${label}</span>
        <span class="metric-value">${value}</span>
        <span class="metric-sub">${text}</span>
        ${hint ? `<span id="burned-hint" class="metric-hint" role="tooltip">${hint}</span>` : ''}
      </div>`;
    const balance = enough && hasBurned ? average(full, 'balance') : null;
    document.getElementById('calorie-metrics').innerHTML = isWeek
      ? tile('Kalorie z posiłków', enough ? formatKcal(average(full, 'eaten')) : '--', 'średnio dziennie')
        + tile('Szacunkowe zużycie', enough && hasBurned ? formatKcal(average(full, 'burned')) : '--', enough && hasBurned ? `na co dzień ${formatKcal(average(full, 'base'))} + treningi ${formatKcal(average(full, 'training'))}` : 'średnio dziennie', BURNED_HINT)
        + tile('Bilans', balance === null ? '--' : this.balanceText(full, formatBalance(balance)), balance === null ? 'średnio dziennie' : `${describeBalance(balance)}, średnio dziennie`)
        + tile('Pełne dni', `${full.length} z ${CALORIE_DAYS}`, 'z nich liczone są średnie')
      : this.calorieDayTiles(days[this.calorieDay], tile);
    this.renderCalorieSwitch(isWeek ? recent : [days[this.calorieDay]], lastWeek);

    const profile = readProfile();
    const missing = [!profile?.birthDate && 'data urodzenia', !profile?.height && 'wzrost', !this.weights.length && 'pomiar wagi'].filter(Boolean);
    document.getElementById('calorie-profile').hidden = hasBurned;
    document.getElementById('calorie-profile-text').textContent = `Do oszacowania zużycia brakuje: ${missing.join(', ')}.`;
    const advice = document.getElementById('calorie-advice');
    advice.hidden = !isWeek || (enough && (!hasBurned || this.calorieWeek > 0)); // porada dotyczy tylko ostatnich 7 dni, nigdy jednego dnia ani dawnego tygodnia
    advice.textContent = !enough
      ? this.calorieWeek ? `W tym tygodniu są mniej niż ${CALORIE_MIN_DAYS} pełne dni, więc nie ma średniej.` : `Porada pojawi się, gdy w ostatnich 7 dniach będą co najmniej ${CALORIE_MIN_DAYS} pełne dni, czyli takie, w których każdy posiłek jest odhaczony albo pominięty.`
      : hasBurned ? calorieAdvice({ days: full, profile, weight: byDate(this.weights).pop().value }).text : '';
    const tone = enough && hasBurned ? this.balanceTone(full) : '';
    advice.className = `week-status ${{ good: 'is-done', watch: '' }[tone] ?? 'is-neutral'}`;

    const weightAge = this.weights.length ? daysBetween(byDate(this.weights).pop().date, dayKey(new Date())) : 0;
    const unknown = recent.reduce((sum, day) => sum + day.trainingUnknown, 0);
    document.getElementById('calorie-note').textContent = [
      weightAge > CALORIE_OLD_WEIGHT ? `Ostatnia waga jest sprzed ${weightAge} dni. Nowy pomiar poprawi dokładność.` : '',
      hasStrava ? '' : 'Bez treningów: nie ma danych ze Stravy.',
      unknown ? `Treningi z ${this.calorieWeek && isWeek ? 'tych' : 'ostatnich'} 7 dni bez podanych kalorii: ${unknown}.` : ''
    ].filter(Boolean).join(' ');

    document.getElementById('calorie-chart-section').hidden = !isWeek;
    if (isWeek) this.drawCalorieChart(caloriePoints(recent), hasBurned);
    document.getElementById('calorie-list').innerHTML = isWeek ? recent.map(day => this.renderCalorieDay(day)).join('') : '';
  },

  // Przełącznik Dzień / Tydzień i strzałki. shown: pokazywane dni, od najnowszego.
  renderCalorieSwitch(shown, lastWeek) {
    const isWeek = this.calorieRange === 'week';
    document.getElementById('calorie-ranges').innerHTML = Object.entries(CALORIE_RANGES).map(([key, label]) =>
      `<button type="button" class="chart-filter-btn ${key === this.calorieRange ? 'is-active' : ''}" aria-pressed="${key === this.calorieRange}" data-click="app.showCalorieRange('${key}')">${label}</button>`).join('');
    document.getElementById('calorie-period').hidden = !isWeek;
    const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    const dates = `${short(shown[shown.length - 1].date)}\u2060–\u2060${short(shown[0].date)}`; // \u2060: daty nie łamią się na telefonie
    const [position, last, unit, names] = isWeek
      ? [this.calorieWeek, lastWeek, 'tydzień', ['Ostatnie 7 dni', 'Poprzednie 7 dni']]
      : [this.calorieDay, this.oldestCalorieDay(), 'dzień', ['Dzisiaj', 'Wczoraj']];
    document.getElementById('calorie-day-name').innerHTML = isWeek
      ? `<span class="week-name">${names[position] ? `${names[position]}, ` : ''}${dates}</span>`
      : dayNameHtml(shown[0].date, { before: names[position] });
    document.getElementById('calorie-chart-title').textContent = `Dzień po dniu, ${dates}`;
    document.getElementById('calorie-day-today').disabled = position === 0;
    [['prev', 'Poprzedni', position >= last], ['next', 'Następny', position === 0]].forEach(([step, label, disabled]) => {
      const button = document.getElementById(`calorie-day-${step}`);
      button.disabled = disabled;
      button.setAttribute('aria-label', `${label} ${unit}`);
    });
  },

  // Bilans dnia liczy się z tego, co już odhaczone. Przy niepełnym dniu widać, czego w nim brakuje.
  calorieDayTiles(day, tile) {
    const today = this.calorieDay === 0;
    const known = this.hasBalance(day);
    const plan = [day.planCalories ? `w planie ${formatKcal(day.planCalories)}` : 'bez planu na ten dzień', day.extras.calories && `spoza planu ${formatKcal(day.extras.calories)}`].filter(Boolean).join(', ');
    return tile('Kalorie z posiłków', day.entries ? formatKcal(day.eaten) : '--', plan)
      + tile('Szacunkowe zużycie', day.burned === null ? '--' : formatKcal(day.burned), day.burned === null ? 'cały dzień' : `na co dzień ${formatKcal(day.base)} + treningi ${formatKcal(day.training)}`, BURNED_HINT)
      + tile('Bilans', known ? (today ? formatBalance(day.balance) : this.balanceText([day], formatBalance(day.balance))) : '--', !known ? (day.burned === null ? 'uzupełnij Moje dane' : calorieReason(day)) : today ? 'na razie, dzień trwa' : day.full ? describeBalance(day.balance) : `niepełny dzień, ${calorieReason(day)}`)
      + tile('Odhaczone', `${day.ticked} z ${day.planned}`, day.skipped ? `✕: ${day.skipped}` : 'posiłki i dodatki');
  },

  // Najwyżej tydzień wstecz i nie wcześniej niż tydzień 0.
  oldestCalorieDay() {
    const start = dietStartWeek();
    return start ? Math.min(CALORIE_DAYS, daysBetween(start, dayKey(new Date()))) : CALORIE_DAYS;
  },

  hasBalance: day => day.balance !== null && day.eaten > 0,

  // Tylko pełne dni: z niepełnego nie wiadomo jeszcze, czy bilans zgadza się z celem.
  balanceTone(days) {
    if (!days.length || !days.every(day => day.full && this.hasBalance(day))) return '';
    return calorieTone(calorieKind({ days, profile: readProfile() || {}, weight: byDate(this.weights).pop()?.value }));
  },

  balanceText(days, text) {
    const tone = this.balanceTone(days);
    return tone ? `<span class="tone-${tone}">${text}</span>` : text;
  },

  moveCalorieDay(step) {
    const change = step === 'today' ? -Infinity : step === 'prev' ? 1 : -1;
    if (this.calorieRange === 'week') this.calorieWeek = Math.max(0, this.calorieWeek + change); // koniec historii pilnuje renderCalories
    else this.calorieDay = Math.min(this.oldestCalorieDay(), Math.max(0, this.calorieDay + change));
    this.renderCalories();
  },

  renderCalorieDay(day) {
    const burned = day.burned === null ? (day.training ? `treningi ${formatKcal(day.training)}` : '') : `szacunkowe zużycie ${formatKcal(day.burned)}${day.training ? ` (w tym treningi ${formatKcal(day.training)})` : ''}`;
    const reason = calorieReason(day);
    const state = day.full ? describeBalance(day.balance) : 'niepełny dzień';
    const value = this.hasBalance(day) ? this.balanceText([day], `${formatBalance(day.balance)} ${state}`) : day.full ? formatKcal(day.eaten) : state;
    return `
      <div class="measurement-item ${day.full ? '' : 'is-partial'}" data-date="${day.date}"><div class="measurement-info">
        <div class="measurement-date">${dayNameHtml(day.date)}</div>
        <div class="measurement-value">${value}</div>
        <div class="measurement-meta">${[day.entries ? `posiłki ${formatKcal(day.eaten)}${day.extras.calories ? ` (w tym spoza planu ${formatKcal(day.extras.calories)})` : ''}` : '', day.skipped ? `✕: ${day.skipped}` : '', burned, reason].filter(Boolean).join(' · ')}</div>
      </div></div>`;
  },

  showCalorieRange(range) {
    if (Object.hasOwn(CALORIE_RANGES, range)) this.calorieRange = range;
    this.renderCalories();
  },

  drawCalorieChart(points, hasBurned) {
    const chart = document.getElementById('calorie-chart');
    this.hideCaloriePoint();
    this.caloriePoints = [];
    document.getElementById('calorie-legend-burned').hidden = !hasBurned;
    const width = chart.clientWidth;
    const height = chart.clientHeight;
    if (!width || !height) return;
    if (!points.length) {
      const text = this.calorieWeek ? 'W tym tygodniu nie ma pełnych dni.' : 'Odhacz wszystkie posiłki z dnia, a pojawi się tu wykres.';
      chart.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="${text}"><text class="chart-empty" x="${width / 2}" y="${height / 2}" text-anchor="middle">${text}</text></svg>`;
      return;
    }
    const [left, right, top, bottom] = [44, 16, 14, 24];
    const values = points.flatMap(point => hasBurned ? [point.eaten, point.burned] : [point.eaten]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const step = [100, 200, 500, 1000, 2000].find(s => Math.ceil(high / s) - Math.floor(low / s) <= 5) || 5000;
    let min = Math.floor(low / step) * step;
    let max = Math.ceil(high / step) * step;
    if (min === max) {
      min -= step;
      max += step;
    }
    const times = points.map(point => parseDay(point.date).getTime());
    const span = times[times.length - 1] - times[0];
    const plotWidth = width - left - right;
    const x = time => span ? left + (time - times[0]) / span * plotWidth : left + plotWidth / 2;
    const y = value => top + (max - value) / (max - min) * (height - top - bottom);
    this.caloriePoints = points.map((point, i) => ({ ...point, x: x(times[i]) }));

    let grid = '';
    for (let value = min; value <= max; value += step) {
      grid += `<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" stroke="rgba(142,203,255,0.14)" /><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${value}</text>`;
    }
    const days = Math.round(span / 86400000);
    const labelCount = span ? Math.min(days, Math.max(1, Math.floor(plotWidth / 90)), 6) : 0;
    let labels = '';
    for (let i = 0; i <= labelCount; i++) {
      const time = labelCount ? times[0] + span * i / labelCount : times[0];
      labels += `<text x="${x(time)}" y="${height - 6}" text-anchor="middle">${new Date(time).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}</text>`;
    }
    const line = (field, color, dash) => `
      <path d="${this.caloriePoints.map((point, i, all) => `${i && daysBetween(all[i - 1].date, point.date) === 1 ? 'L' : 'M'}${point.x} ${y(point[field])}`).join('')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" ${dash} />
      ${this.caloriePoints.map(point => `<circle cx="${point.x}" cy="${y(point[field])}" r="4" fill="${color}" stroke="#070c16" stroke-width="2" />`).join('')}`;
    chart.innerHTML = `
      <svg width="${width}" height="${height}" role="img" aria-label="Wykres kalorii z posiłków i zużycia. Te same dni są na liście poniżej.">
        ${grid}${labels}
        ${hasBurned ? line('burned', '#ffb454', 'stroke-dasharray="6 4"') : ''}
        ${line('eaten', '#52e5d1', '')}
        <line id="calorie-marker" y1="${top}" y2="${height - bottom}" stroke="rgba(244,251,255,0.5)" visibility="hidden" />
      </svg>`;
  },

  showCaloriePoint(event) {
    if (!this.caloriePoints.length) return;
    const chart = document.getElementById('calorie-chart');
    const pointerX = event.clientX - chart.getBoundingClientRect().left;
    const point = this.caloriePoints.reduce((best, p) => Math.abs(p.x - pointerX) <= Math.abs(best.x - pointerX) ? p : best);
    const marker = document.getElementById('calorie-marker');
    marker.setAttribute('x1', point.x);
    marker.setAttribute('x2', point.x);
    marker.setAttribute('visibility', 'visible');
    this.markCalorieDay(point.date);
    const tooltip = document.getElementById('calorie-tooltip');
    tooltip.textContent = [point.label, `posiłki ${formatKcal(point.eaten)}`, ...(point.burned === null ? [] : [`zużycie ${formatKcal(point.burned)}`, `bilans ${formatBalance(point.balance)}`])].join('\n');
    tooltip.hidden = false;
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = `${chart.offsetLeft + Math.min(Math.max(point.x, half), chart.clientWidth - half)}px`;
    tooltip.style.top = `${chart.offsetTop + tooltip.offsetHeight + 14}px`;
  },

  // Dzień wskazany na wykresie jest wyróżniony na liście pod nim.
  markCalorieDay(date) {
    document.querySelectorAll('#calorie-list .measurement-item').forEach(item => item.classList.toggle('is-chosen', item.dataset.date === date));
  },

  hideCaloriePoint() {
    this.markCalorieDay(null);
    document.getElementById('calorie-tooltip').hidden = true;
    document.getElementById('calorie-marker')?.setAttribute('visibility', 'hidden');
  }
});

window.addEventListener('load', () => {
  const chart = document.getElementById('calorie-chart');
  chart.addEventListener('pointermove', event => app.showCaloriePoint(event));
  chart.addEventListener('pointerdown', event => app.showCaloriePoint(event));
  chart.addEventListener('pointerleave', () => app.hideCaloriePoint());
  window.addEventListener('resize', () => app.renderCalories());
});
