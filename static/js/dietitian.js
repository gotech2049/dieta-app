// Dla dietetyka: raport z pomiarów i treningów (Excel, PDF, e-mail) oraz przypomnienie o wysłaniu.
// Dane i synchronizacja są w measurements-data.js, a układ tabeli w dietitian-excel.js.

function openMailDraft(subject, body) {
  const link = document.createElement('a');
  link.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  link.click();
}

// Imię i nazwisko, tylko na życzenie i tylko w tej przeglądarce. Nazwa klucza trzyma je poza kopią danych i synchronizacją.
const REPORT_NAME_KEY = 'dieta_report_name_v1'; // { first, last }

const GAP_LINES = 6; // dłuższa lista mogłaby nie zmieścić się w linku otwierającym pocztę

// Wyjaśnienie pustych miejsc w tabeli albo pusty tekst. weeks: poniedziałki kolejnych tygodni tabeli, od tygodnia 1.
// Przy tygodniu z zaznaczonym „Brak pomiarów” jest powód, ale tylko wyjazd: reszta samopoczucia jest w tabeli, nie w treści e-maila.
// Bieżący tydzień jeszcze trwa, a czego w ogóle nie mierzono, tego nie brakuje.
function missingWeeksNote({ weeks, weights, circumferences, notes = [], today = dayKey(new Date()) }) {
  const kinds = [['wagi', weights], ['obwodów', circumferences]].filter(([, list]) => list.length);
  const groups = [];
  weeks.forEach((week, i) => {
    if (dietAddDays(week, 6) >= today) return;
    const reasons = ['vacation', 'trip'].filter(tag => notes.some(note => note.tags?.includes(tag) && dietInWeek(note.date, week))).map(tag => NOTE_TAGS[tag]);
    const missing = kinds.length && isUnmeasuredWeek(week, notes, [...weights, ...circumferences])
      ? ['pomiarów', ...reasons].join(', ')
      : kinds.filter(([, list]) => !list.some(item => dietInWeek(item.date, week))).map(([name]) => name).join(' i ');
    const last = groups[groups.length - 1];
    if (!missing) return;
    if (last?.missing === missing && last.to === i) Object.assign(last, { to: i + 1, end: week });
    else groups.push({ missing, from: i + 1, to: i + 1, start: week, end: week });
  });
  if (!groups.length) return '';
  const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
  const lines = groups.slice(-GAP_LINES).map(({ missing, from, to, start, end }) =>
    `– ${from === to ? `tydzień ${from}` : `tygodnie ${from}–${to}`} (${short(start)}–${short(dietAddDays(end, 6))}): brak ${missing}`);
  if (groups.length > GAP_LINES) lines.unshift('– wcześniejsze przerwy widać w tabeli');
  return `Puste miejsca w tabeli to tygodnie bez pomiaru:\n${lines.join('\n')}`;
}

// Numery tygodni w skrócie i z datami, np. „1–3 diety (09.11–29.11), 5 diety (07.12–13.12)”. mondays[numer] = poniedziałek.
function weekRanges(numbers, mondays) {
  const ranges = [];
  numbers.forEach(number => {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === number - 1) last[1] = number;
    else ranges.push([number, number]);
  });
  const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
  return ranges.map(([from, to]) => `${from === to ? from : `${from}–${to}`} diety (${short(mondays[from])}–${short(dietAddDays(mondays[to], 6))})`).join(', ');
}

// Co jest w raporcie, a czego brakuje: [{ state, text, target }]. weeks: poniedziałki tygodni tabeli od tygodnia 1.
// state: ok, required (bez tego raport nie wyjdzie), missing (warto uzupełnić) albo info (puste pole może być w porządku). target: gdzie to uzupełnić.
function reportCheck({ start, weeks, weights, circumferences, trainings, summaries, notes, profile, person, today = dayKey(new Date()) }) {
  const items = [];
  const add = (state, text, target) => items.push({ state, text, target });
  const all = [weekOf(start).start, ...weeks];
  const within = (list, week) => list.filter(item => item.date >= start && dietInWeek(item.date, week));
  const inWeeks = numbers => `${numbers.length === 1 ? 'w tygodniu' : 'w tygodniach'} ${weekRanges(numbers, all)}`;
  const emptyWeeks = has => all.map((week, i) => has(week) ? -1 : i).filter(i => i >= 0);

  const personal = [['imienia', person.firstName, 'first'], ['nazwiska', person.lastName, 'last'], ['celu', person.goal, 'goal']].filter(([, value]) => !value);
  if (personal.length) add('missing', `Dane do raportu: brak ${personal.map(([name]) => name).join(', ')}`, personal[0][2]);
  else add('ok', 'Imię, nazwisko i cel');
  const body = [!profile?.birthDate && 'daty urodzenia', !profile?.height && 'wzrostu'].filter(Boolean);
  if (body.length) add('missing', `Moje dane: brak ${body.join(' i ')}`, 'profile');
  else add('ok', 'Wiek i wzrost');

  // Zaznaczony „Brak pomiarów” to nie brak do uzupełnienia.
  const measurements = [...weights, ...circumferences];
  const away = new Set(all.filter(week => isUnmeasuredWeek(week, notes, measurements)));
  const noWeight = emptyWeeks(week => away.has(week) || within(weights, week).length);
  if (noWeight.length) add('missing', `Waga: brak ${inWeeks(noWeight)}`, 'weight');
  else add('ok', 'Waga: komplet');

  const measured = week => Object.keys(CIRCUMFERENCE_LABELS).filter(field => within(circumferences, week).some(item => item[field]));
  const noCircumference = emptyWeeks(week => away.has(week) || measured(week).length);
  if (noCircumference.length) add('missing', `Obwody: brak ${inWeeks(noCircumference)}`, 'circumference');
  const used = new Set(all.flatMap(measured));
  let partial = false;
  if (used.size) {
    Object.entries(CIRCUMFERENCE_LABELS).forEach(([field, label]) => {
      const missing = emptyWeeks(week => !measured(week).length || measured(week).includes(field));
      if (!missing.length) return;
      partial = true;
      if (used.has(field)) add('missing', `${label}: brak ${inWeeks(missing)}`, 'circumference');
      else add('info', `${label}: bez żadnego pomiaru`, 'circumference');
    });
  }
  if (!noCircumference.length && !partial) add('ok', 'Obwody: komplet');

  const hasReason = week => notes.some(note => dietInWeek(note.date, week) && noteEvents(note).some(label => label !== NOTE_TAGS.nomeasure));
  const explained = emptyWeeks(week => !away.has(week) || !hasReason(week));
  const unexplained = emptyWeeks(week => !away.has(week) || hasReason(week));
  const skipped = emptyWeeks(week => week === all[0] || away.has(week) || dietAddDays(week, 6) >= today || measurements.some(item => dietInWeek(item.date, week)));
  if (explained.length) add('ok', `Brak pomiarów zaznaczony, z powodem, ${inWeeks(explained)}`);
  if (unexplained.length) add('info', `Brak pomiarów zaznaczony, ale bez powodu, ${inWeeks(unexplained)}`, `notes-${all[unexplained[0]]}`);
  if (skipped.length) add('info', `Ani jednego pomiaru ${inWeeks(skipped)}. Urlop albo podróż? Zaznacz „Brak pomiarów”`, `notes-${all[skipped[0]]}`);

  // Tydzień 0 to w tabeli tylko pomiar początkowy, bez treningów i samopoczucia.
  if (weeks.length) {
    const noTraining = emptyWeeks(week => week === all[0] || hasWeekTraining(week, trainings, summaries) || isWeekWithoutTraining(week, trainings, summaries));
    // Bieżący tydzień jeszcze trwa, więc nie blokuje wysyłki.
    const isOver = number => dietAddDays(all[number], 6) < today;
    const required = noTraining.filter(isOver);
    if (required.length) items.unshift({ state: 'required', text: `Treningi (obowiązkowe): brak ${inWeeks(required)}`, target: 'weeks' });
    else if (noTraining.length) add('info', `Treningi: nic jeszcze nie wpisano ${inWeeks(noTraining)}, ten tydzień trwa`, 'weeks');
    const partial = emptyWeeks(week => week === all[0] || !isTrainingPartial(week, trainings, summaries));
    if (partial.length) add('missing', `Treningi: brak opisu, liczby albo czasu ${inWeeks(partial)}`, 'weeks');
    if (!noTraining.length && !partial.length) add('ok', 'Treningi: komplet');
    const noEvents = emptyWeeks(week => week === all[0] || notes.some(note => dietInWeek(note.date, week) && noteEvents(note).length));
    if (noEvents.length) add('info', `Samopoczucie: nic nie zaznaczono ${inWeeks(noEvents)}`, 'notes');
    else add('ok', 'Samopoczucie: zaznaczone w każdym tygodniu');
  }
  return items;
}

// Podpowiedź ze Stravy na jeden tydzień: { types: { cardio: { count, minutes, kind, items } }, until }.
// Tylko na ekran dla właścicielki konta. Zasady Stravy nie pozwalają przekazywać tych danych dalej, dlatego nigdy nie trafiają
// do wartości pól, zapisu, tabeli ani e-maila. Do raportu idzie to, co właścicielka sama wpisze.
function stravaWeekHint(copy, week) {
  const items = mergeStravaDuplicates(copy.activities).filter(item => dietInWeek(item.date, week)).reverse();
  const types = {};
  REPORT_TRAININGS.forEach(type => {
    const some = items.filter(item => reportCategory(item.kind) === type);
    if (some.length) types[type] = { count: some.length, minutes: Math.round(sumOf(some, 'seconds') / 60), kind: uniqueNames(some.map(item => item.name)), items: some };
  });
  const fetched = new Date(copy.fetchedAt);
  return { types, until: dayKey(fetched) <= dietAddDays(week, 6) ? fetched : null };
}

const KIND_EXAMPLES = { strength: 'np. całe ciało', cardio: 'np. bieganie', interval: 'np. tabata', sport: 'np. zumba', other: 'np. spacer' };

const CHECK_MARKS = { ok: ['✓', 'jest'], required: ['!', 'brakuje, obowiązkowe'], missing: ['!', 'brakuje'], info: ['–', 'do sprawdzenia'] };
const CHECK_PAGES = ['profile', 'weight', 'circumference', 'notes']; // te rzeczy uzupełnia się w Pomiarach

let app = {
  ...sharedActions,
  reportPage: 0, // tygodnie w formularzu treningów: 0 = najnowsza para

  init() {
    this.loadData();
    this.fixIds();
    this.prepareForm();
    const addMessage = document.getElementById('dietitian-add-message');
    addMessage.addEventListener('change', () => {
      const message = document.getElementById('dietitian-message');
      message.classList.toggle('hidden', !addMessage.checked);
      if (addMessage.checked) message.focus();
    });
    document.getElementById('dietitian-weeks').addEventListener('change', event => this.saveReportWeek(event.target.closest('[data-week]'), event.target));
    document.getElementById('dietitian-start').addEventListener('change', event => {
      event.target.dataset.chosen = 'yes';
      this.reportPage = 0;
      this.renderReportWeeks();
      this.renderGapsNote();
    });
    document.getElementById('dietitian-goal').addEventListener('change', event => { event.target.dataset.chosen = 'yes'; });
    ['first', 'last', 'remember'].forEach(name => document.getElementById(`dietitian-${name}`).addEventListener('input', () => this.saveName()));
    document.getElementById('report-check').addEventListener('click', event => { if (event.target.closest('a')) this.keepForm(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') this.closePreview(); });
    if (this.restoreForm()) this.showPreview();
    // Powrót przyciskiem przeglądarki może pokazać stronę z pamięci, ze starymi danymi.
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      sessionStorage.removeItem(REPORT_DRAFT_KEY);
      this.loadData();
      this.refresh();
    });
    // Zapis w drugiej karcie: wczytaj go, żeby następny zapis stąd nie usunął tamtego wpisu.
    window.addEventListener('storage', () => {
      this.loadData();
      this.refresh();
    });
  },

  saveName() {
    const [first, last, remember] = ['first', 'last', 'remember'].map(name => document.getElementById(`dietitian-${name}`));
    if (remember.checked) localStorage.setItem(REPORT_NAME_KEY, JSON.stringify({ first: first.value.trim(), last: last.value.trim() }));
    else localStorage.removeItem(REPORT_NAME_KEY);
  },

  fillName() {
    let name = null;
    try { name = JSON.parse(localStorage.getItem(REPORT_NAME_KEY)); } catch { /* uszkodzony zapis: puste pola */ }
    if (!name) return;
    document.getElementById('dietitian-remember').checked = true;
    ['first', 'last'].forEach(field => { document.getElementById(`dietitian-${field}`).value = typeof name[field] === 'string' ? name[field] : ''; });
  },

  // Pusty formularz, najwyżej z zapamiętanym imieniem i nazwiskiem. Wiadomości aplikacja nie zapisuje.
  prepareForm() {
    document.getElementById('dietitian-form').reset();
    this.reportPage = 0;
    this.fillName();
    document.getElementById('dietitian-message').classList.add('hidden');
    ['start', 'goal'].forEach(name => { delete document.getElementById(`dietitian-${name}`).dataset.chosen; });
    this.refresh();
  },

  // Po synchronizacji: nowe dane, ale bez zmiany tego, co już wybrano albo właśnie się wpisuje.
  refresh() {
    const start = document.getElementById('dietitian-start');
    const goal = document.getElementById('dietitian-goal');
    start.max = dayKey(new Date());
    if (!start.dataset.chosen) start.value = this.startDate() || dietFirstDay(this.circumferences, this.weights);
    if (!goal.dataset.chosen) goal.value = (GOALS[readProfile()?.goal] || '').toUpperCase();
    if (!document.getElementById('dietitian-weeks').contains(document.activeElement)) this.renderReportWeeks();
    this.renderGapsNote();
    this.renderReminder();
    if (document.getElementById('report-preview').classList.contains('open')) this.renderPreview();
  },

  // ---------- Podgląd przed wysłaniem ----------

  showPreview(event) {
    event?.preventDefault();
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    this.renderPreview();
    const preview = document.getElementById('report-preview');
    preview.classList.add('open');
    preview.querySelector('.dialog').scrollTop = 0;
    document.getElementById('report-preview-title').focus();
  },

  closePreview() {
    this.closeDialog('report-preview');
  },

  renderPreview() {
    const items = reportCheck({
      start: document.getElementById('dietitian-start').value, weeks: this.reportWeeks(), weights: this.weights, circumferences: this.circumferences,
      trainings: this.trainings, summaries: this.summaries, notes: this.notes, profile: readProfile(), person: this.reportPerson()
    });
    const blocked = items.some(item => item.state === 'required');
    const missing = blocked || items.some(item => item.state === 'missing');
    const summary = document.getElementById('report-check-summary');
    summary.textContent = blocked ? 'Najpierw uzupełnij treningi, są obowiązkowe. Jeśli w którymś tygodniu ich nie było, zaznacz „Bez treningów”.' : missing ? 'Czegoś brakuje. Możesz to uzupełnić albo wysłać raport tak, jak jest.' : 'Wszystkie pomiary i dane są w raporcie.';
    summary.classList.toggle('is-done', !missing);
    document.querySelectorAll('#report-preview .dialog-actions button:not(.report-back)').forEach(button => { button.disabled = blocked; });
    const action = target => !target ? ''
      : target.startsWith('notes-') ? `<a href="app-measurements.html#${target}">zaznacz</a>`
      : CHECK_PAGES.includes(target) ? `<a href="app-measurements.html#${target}">uzupełnij</a>`
      : `<button type="button" data-click="app.fixInForm('${target}')">uzupełnij</button>`;
    document.getElementById('report-check').innerHTML = items.map(({ state, text, target }) => `
      <li class="is-${state}"><span class="report-mark" role="img" aria-label="${CHECK_MARKS[state][1]}">${CHECK_MARKS[state][0]}</span><span>${text}</span>${action(target)}</li>`).join('');
    document.getElementById('report-table').innerHTML = dietitianTableHtml(this.dietitianSheet());
  },

  fixInForm(target) {
    this.closePreview();
    if (target === 'weeks') { // najnowszy tydzień do uzupełnienia, także spoza widocznej pary
      const weeks = this.reportWeeks().reverse();
      const index = [week => this.isTrainingMissing(week), week => this.isPartial(week)].map(test => weeks.findIndex(test)).find(i => i >= 0);
      this.reportPage = Math.floor((index || 0) / REPORT_WEEKS);
      this.renderReportWeeks();
    }
    const week = ['.is-missing', '.is-partial', ''].map(state => document.querySelector(`#dietitian-weeks .report-week${state}`)).find(Boolean);
    const field = target === 'weeks' ? week?.querySelector('input') : document.getElementById(`dietitian-${target}`);
    field?.scrollIntoView({ block: 'center' });
    field?.focus();
  },

  // Przejście do Pomiarów nie może skasować tego, co już wpisano.
  keepForm() {
    const fields = Object.fromEntries([...document.querySelectorAll('#dietitian-form [id^="dietitian-"]')].filter(input => input.matches('input, select, textarea'))
      .map(input => [input.id, { value: input.value, checked: input.checked, chosen: input.dataset.chosen }]));
    sessionStorage.setItem(REPORT_DRAFT_KEY, JSON.stringify(fields));
  },

  restoreForm() {
    let fields = null;
    try { fields = JSON.parse(sessionStorage.getItem(REPORT_DRAFT_KEY)); } catch { /* uszkodzony zapis: zwykły formularz */ }
    sessionStorage.removeItem(REPORT_DRAFT_KEY);
    if (!fields) return false;
    Object.entries(fields).forEach(([id, { value, checked, chosen }]) => {
      const input = document.getElementById(id);
      // Startu i celu nie wybrano ręcznie: mogły się właśnie zmienić w Pomiarach.
      if (!input || (['dietitian-start', 'dietitian-goal'].includes(id) && !chosen)) return;
      if (input.type === 'checkbox') input.checked = checked;
      else input.value = value;
      if (chosen) input.dataset.chosen = chosen;
    });
    document.getElementById('dietitian-message').classList.toggle('hidden', !document.getElementById('dietitian-add-message').checked);
    this.refresh();
    return true;
  },

  gapsNote() {
    return missingWeeksNote({ weeks: this.reportWeeks(), weights: this.weights, circumferences: this.circumferences, notes: this.notes });
  },

  // Pokazuje dokładnie ten tekst, który trafi do e-maila.
  renderGapsNote() {
    const text = this.gapsNote();
    document.getElementById('dietitian-gaps').hidden = !text;
    document.getElementById('dietitian-gaps-text').textContent = text;
  },

  renderReminder() {
    const text = sendReminder();
    document.getElementById('send-reminder').hidden = !text;
    document.getElementById('send-reminder-text').textContent = text;
  },

  markSent() {
    saveProfile(cleanProfile({ ...readProfile(), sentDate: dayKey(new Date()) }));
    this.renderReminder();
    this.showMessage('Zapisano wysyłkę. Następne przypomnienie za 2 tygodnie.', 'success');
  },

  // Tygodnie z tabeli dietetyka (jej pierwszy tydzień to ten po pomiarze początkowym), po kolei.
  // Od poniedziałku do środy bieżący tydzień dopiero się zaczął, więc go pomijamy.
  reportWeeks(today = dayKey(new Date())) {
    const from = document.getElementById('dietitian-start').value;
    if (!isDay(from)) return [];
    const first = dietAddDays(weekOf(from).start, 7);
    const current = weekOf(today).start;
    const early = today <= dietAddDays(current, 2) && current > first;
    const last = early ? dietAddDays(current, -7) : current;
    const weeks = [];
    for (let week = first; week <= last; week = dietAddDays(week, 7)) weeks.push(week);
    return weeks;
  },

  renderReportWeeks() {
    const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    const kindInput = (type, value) => `<input type="text" maxlength="${REPORT_KIND_LENGTH}" autocomplete="off" data-type="${type}" data-field="kind" value="${this.escapeHtml(value).replace(/"/g, '&quot;')}" placeholder="${KIND_EXAMPLES[type]}" aria-label="${TRAINING_LABELS[type]}, co to było" />`;
    const input = (type, field, value, label) => `<input type="number" inputmode="numeric" min="0" max="${REPORT_LIMITS[field]}" step="1" data-type="${type}" data-field="${field}" value="${value || ''}" aria-label="${TRAINING_LABELS[type]}, ${label}" />`;
    const weeks = this.reportWeeks();
    const form = week => `
      <div class="report-week ${this.isTrainingMissing(week) ? 'is-missing' : ''} ${this.isPartial(week) ? 'is-partial' : ''}" data-week="${week}" role="group" aria-label="Tydzień ${weeks.indexOf(week) + 1} diety (${short(week)}–${short(dietAddDays(week, 6))})">
        <strong>Tydzień ${weeks.indexOf(week) + 1} diety (${short(week)}–${short(dietAddDays(week, 6))})</strong><span class="report-type">typ treningu</span><span>co to było</span><span>ile razy</span><span>minuty</span>
        ${REPORT_TRAININGS.map(type => {
          const { count, minutes, kind } = weekTraining(type, week, this.trainings, this.summaries);
          return `<div class="report-type">${TRAINING_LABELS[type]}</div>${kindInput(type, kind)}${input(type, 'count', count, 'ile razy')}${input(type, 'minutes', minutes, 'razem minut')}<div class="strava-hint" data-hint="${type}" hidden></div>`;
        }).join('')}
        <div class="strava-hint" data-hint="until" hidden></div>
        <label class="report-none"><input type="checkbox" data-none ${isWeekWithoutTraining(week, this.trainings, this.summaries) ? 'checked' : ''} ${hasWeekTraining(week, this.trainings, []) ? 'disabled' : ''} />Bez treningów</label>
      </div>`;
    const lastPage = Math.max(0, Math.ceil(weeks.length / REPORT_WEEKS) - 1);
    this.reportPage = Math.min(this.reportPage, lastPage);
    const end = weeks.length - this.reportPage * REPORT_WEEKS;
    const start = Math.max(0, end - REPORT_WEEKS);
    ['prev', 'today', 'next'].forEach(step => { document.getElementById(`report-weeks-${step}`).hidden = !lastPage; });
    document.getElementById('report-weeks-prev').disabled = this.reportPage === lastPage;
    ['today', 'next'].forEach(step => { document.getElementById(`report-weeks-${step}`).disabled = this.reportPage === 0; });
    document.getElementById('dietitian-weeks').innerHTML = weeks.length
      ? `<div class="report-weeks">${weeks.slice(start, end).map(form).join('')}</div>`
      : '<p>Treningi wpiszesz od tygodnia 1, czyli od poniedziałku po starcie.</p>';
    this.renderStravaHints();
    this.renderTrainingReminder();
  },

  // Osobno od pól formularza: szary tekst w pustym polu i lista treningów pod nim. Wartości pól się nie zmieniają.
  renderStravaHints() {
    const copy = strava.read();
    document.getElementById('strava-hint-info').hidden = !copy;
    const line = item => `<li>${strava.shortDay(item.date)} ${this.escapeHtml(item.name) || 'Trening'}, ${formatTime([item])}</li>`;
    document.querySelectorAll('#dietitian-weeks .report-week').forEach(element => {
      const { types, until } = copy ? stravaWeekHint(copy, element.dataset.week) : { types: {}, until: null };
      const show = (name, html) => {
        const hint = element.querySelector(`[data-hint="${name}"]`);
        hint.innerHTML = html;
        hint.hidden = !html;
      };
      REPORT_TRAININGS.forEach(type => {
        const hint = types[type];
        element.querySelectorAll(`[data-type="${type}"]`).forEach(input => {
          const { field } = input.dataset;
          input.placeholder = hint?.[field] ? `${field === 'kind' ? 'Strava:' : 'np.'} ${hint[field]}` : field === 'kind' ? KIND_EXAMPLES[type] : '';
        });
        show(type, hint ? `<b>Strava: ${hint.count} ×, razem ${hint.minutes} min</b><ul>${hint.items.map(line).join('')}</ul>` : '');
      });
      show('until', until ? `<p>Dane ze Stravy są do ${until.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}, późniejszych treningów jeszcze tu nie ma.</p>` : '');
    });
  },

  renderTrainingReminder() {
    const weeks = this.reportWeeks();
    const missing = weeks.map((week, i) => this.isTrainingMissing(week) ? i + 1 : 0).filter(Boolean);
    const reminder = document.getElementById('training-reminder');
    reminder.hidden = !missing.length;
    reminder.textContent = missing.length ? `Uzupełnij treningi: ${missing.length === 1 ? 'tydzień' : 'tygodnie'} ${weekRanges(missing, [null, ...weeks])}.` : '';
  },

  moveReportWeeks(step) {
    this.reportPage = step === 'today' ? 0 : Math.max(0, this.reportPage + (step === 'prev' ? 1 : -1));
    this.renderReportWeeks();
  },

  isTrainingMissing(week) {
    return !hasWeekTraining(week, this.trainings, this.summaries) && !isWeekWithoutTraining(week, this.trainings, this.summaries) && dietAddDays(week, 6) < dayKey(new Date());
  },

  isPartial(week) {
    return isTrainingPartial(week, this.trainings, this.summaries);
  },

  // Zapisuje się od razu po zmianie pola. Treningów dodanych ręcznie nie da się tu odjąć.
  // „Bez treningów” i liczby wykluczają się: liczy się to, co zmieniono ostatnio.
  saveReportWeek(element, changed) {
    if (!element) return;
    const week = element.dataset.week;
    const none = element.querySelector('[data-none]');
    if (changed === none && none.checked) element.querySelectorAll('[data-type]').forEach(input => { input.value = ''; });
    // Zapisujemy tylko to, czego nie wiadomo z wpisów ręcznych.
    const fields = {};
    element.querySelectorAll('[data-type]').forEach(input => {
      const { type, field } = input.dataset;
      const added = weekTraining(type, week, this.trainings, [])[field];
      fields[type] ||= {};
      if (field === 'kind') {
        input.value = input.value.trim() || added;
        fields[type].kind = input.value === added ? '' : input.value;
        return;
      }
      if (input.validity.valid && Number(input.value) < added) input.value = added;
      fields[type][field] = input.validity.valid && Number(input.value) > added ? Number(input.value) : 0;
    });
    const typed = REPORT_TRAININGS.some(type => fields[type].count || fields[type].minutes || fields[type].kind);
    if (typed) none.checked = false;
    const entry = typed || none.checked ? MEASUREMENT_CLEANERS.summaries({ date: week, ...fields, none: none.checked }) : null;
    this.summaries = this.summaries.filter(item => item.date !== week);
    // Stały identyfikator: ten sam tydzień na dwóch urządzeniach to jeden wpis.
    if (entry) this.summaries.push({ id: `s_${week.replace(/-/g, '')}`, date: week, ...entry });
    this.saveData();
    element.classList.toggle('is-missing', this.isTrainingMissing(week));
    element.classList.toggle('is-partial', this.isPartial(week));
    this.renderTrainingReminder();
  },

  reportPerson() {
    const field = name => document.getElementById(`dietitian-${name}`).value.trim();
    return { firstName: field('first'), lastName: field('last'), goal: field('goal') };
  },

  // Tabela w układzie arkusza dietetyka: ta sama w podglądzie, na wydruku i w pliku.
  dietitianSheet() {
    return buildDietitianSheet({
      circumferences: this.circumferences,
      weights: this.weights,
      trainings: this.trainings,
      notes: this.notes,
      summaries: this.summaries,
      profile: readProfile(),
      person: this.reportPerson(),
      start: document.getElementById('dietitian-start').value
    });
  },

  dietitianFile() {
    return new File([buildDietitianXlsx(this.dietitianSheet())], `monitorowanie-postepow-${dayKey(new Date())}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  },

  async saveDietitianExcel() {
    const file = this.dietitianFile();
    this.closePreview();
    this.showMessage((await saveFile(file, file.name)).text, 'success');
  },

  // Telefon i iPad: plik idzie prosto do wybranej aplikacji (np. Mail) i nie zapisuje się na urządzeniu.
  // Komputer: strona nie może sama dodać załącznika, więc zapisuje plik i otwiera gotową wiadomość.
  async emailDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const file = this.dietitianFile();
    const name = ['first', 'last'].map(field => document.getElementById(`dietitian-${field}`).value.trim()).filter(Boolean).join(' ');
    const message = document.getElementById('dietitian-add-message').checked ? document.getElementById('dietitian-message').value.trim() : '';
    const gaps = document.getElementById('dietitian-add-gaps').checked ? this.gapsNote() : '';
    const title = `Pomiary${name ? ` – ${name}` : ''}`;
    const text = `Dzień dobry,\n\nw załączniku przesyłam moje pomiary.${gaps ? `\n\n${gaps}` : ''}${message ? `\n\n${message}` : ''}${name ? `\n\n${name}` : ''}`;
    if (isPhoneOrTablet(navigator)) {
      try {
        await navigator.share({ files: [file], title, text });
        this.closePreview();
        this.markSent();
      } catch (error) {
        if (error.name === 'AbortError') return; // zamknięte okno wyboru aplikacji
        this.closePreview();
        this.showMessage('Nie udało się otworzyć poczty. Wyślij pomiary z komputera.', 'error');
      }
      return;
    }
    const saved = await saveFile(file, file.name);
    this.closePreview();
    this.showMessage(`${saved.text} Dodaj go jako załącznik do otwartej wiadomości.`, 'success');
    saveProfile(cleanProfile({ ...readProfile(), sentDate: dayKey(new Date()) }));
    this.renderReminder();
    openMailDraft(title, text);
  },

  // PDF robi okno drukowania systemu, na stronie jest wtedy tylko tabela.
  printDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const area = document.getElementById('dietitian-print');
    area.innerHTML = dietitianTableHtml(this.dietitianSheet());
    window.addEventListener('afterprint', () => { area.innerHTML = ''; }, { once: true });
    window.print();
  }
};
