// Dla dietetyka: raport z pomiarów i treningów (Excel, PDF, e-mail) oraz przypomnienie o wysłaniu.
// Dane i synchronizacja są w measurements-data.js, a układ tabeli w dietitian-excel.js.

const SENT_BEFORE_KEY = 'dieta_sent_before'; // data poprzedniej wysyłki, na wypadek odpowiedzi „Jeszcze nie”; w sessionStorage

// Windows nie otwiera dłuższych adresów „mailto:”, i nie zgłasza przy tym błędu.
const MAIL_LINK_LIMIT = 2000;
const mailLink = (address, subject, body) => `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;

function openMailDraft(address, subject, body) {
  const link = document.createElement('a');
  link.href = mailLink(address, subject, body);
  link.click();
}

// Numery tygodni w skrócie i z datami, np. „1–3 (09.11–29.11), 5 (07.12–13.12)”. mondays[numer] = poniedziałek.
function weekRanges(numbers, mondays) {
  const ranges = [];
  numbers.forEach(number => {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === number - 1) last[1] = number;
    else ranges.push([number, number]);
  });
  const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
  return ranges.map(([from, to]) => `${from === to ? from : `${from}–${to}`} (${short(mondays[from])}–${short(dietAddDays(mondays[to], 6))})`).join(', ');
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

  const personal = [['imienia', person.firstName], ['nazwiska', person.lastName], ['celu', person.goal]].filter(([, value]) => !value);
  if (personal.length) add('missing', `Moje dane: brak ${personal.map(([name]) => name).join(', ')}`, 'profile');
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

  const marked = emptyWeeks(week => !away.has(week));
  const skipped = emptyWeeks(week => week === all[0] || away.has(week) || dietAddDays(week, 6) >= today || measurements.some(item => dietInWeek(item.date, week)));
  if (marked.length) add('ok', `Brak pomiarów zaznaczony ${inWeeks(marked)}`);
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
    const without = emptyWeeks(week => week === all[0] || !isWeekWithoutTraining(week, trainings, summaries));
    if (without.length) add('ok', `Bez treningów zaznaczone ${inWeeks(without)}`);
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
const CHECK_PAGES = ['weight', 'circumference', 'notes']; // te rzeczy uzupełnia się w Pomiarach

// ---------- Propozycje pytań do dietetyka ----------

const ASKED_KEY = 'dieta_asked_v1'; // { pytanie: data wysłania }, bez treści; tylko w tej przeglądarce
const ASK_AGAIN_DAYS = 28; // o wagę można zapytać ponownie, reszta pytań jest jednorazowa

function readAsked() {
  const asked = reminderData(ASKED_KEY);
  return asked && typeof asked === 'object' && !Array.isArray(asked) ? asked : {};
}

// Pytanie o wagę: { id, text } albo null. Liczby są te same, które dietetyk widzi w tabeli.
function weightQuestion(now) {
  const weights = healthWeights();
  const { goal, height } = readProfile() || {};
  const last = weights[weights.length - 1];
  if (goal === 'loss' && height && last && last.value / (height / 100) ** 2 < LOW_BMI) {
    return { id: 'low', text: 'Czy przy mojej obecnej wadze nadal mam ją obniżać?' };
  }
  const span = weightSpan(weights, now);
  if (!span || (span.change > 0 && isPeriodWeek(span.last.date))) return null;
  const weekly = span.change / span.days * 7;
  if (Math.abs(weekly) / span.earlier.value > FAST_WEEKLY + 1e-6) {
    return { id: 'pace', text: `Waga ${weekly < 0 ? 'spada' : 'rośnie'} średnio o ${oneDecimal(Math.abs(weekly))} kg na tydzień. Czy to dobre tempo?` };
  }
  const share = span.change / span.earlier.value;
  if (goal === 'loss' && share > -SLOW_CHANGE / 2 || goal === 'gain' && share < SLOW_CHANGE / 2) {
    return { id: 'stall', text: `Od ${span.days} dni waga ${goal === 'loss' ? 'nie spada' : 'nie rośnie'}. Czy zmienić coś w planie?` };
  }
  return null;
}

// Zaznaczenia z „Na co uważać” jako tekst do wiadomości albo pusty tekst. Trafia do niej tylko po kliknięciu.
const HEALTH_MESSAGE_TITLE = 'Informacje o moim zdrowiu:';
function healthMessage(health = readHealth()) {
  const lower = text => text.charAt(0).toLowerCase() + text.slice(1);
  const details = {
    injury: () => (health.injuries || []).map(place => lower(INJURIES[place].label)).join(', '),
    fracture: () => Object.entries(health.fractures || {}).map(([place, date]) => `${lower(FRACTURES[place].label)}${date ? ` (${app.formatDate(date)})` : ''}`).join(', '),
    other: () => health.name
  };
  const lines = (health?.watch || []).map(problem => [HEALTH_PROBLEMS[problem], problem in details ? details[problem]() : health.meds?.[problem]?.name, problem])
    .filter(([, detail, problem]) => detail || problem !== 'other') // samo „Inne” nic nie mówi
    .map(([label, detail]) => `- ${label}${detail ? `: ${detail}` : ''}`);
  return lines.length ? [HEALTH_MESSAGE_TITLE, ...lines].join('\n') : '';
}

// Bez danych ze Stravy i bez nazw chorób, leków i urazów.
function reportQuestions(now = new Date()) {
  const calories = readProfile()?.calories;
  const asked = readAsked();
  return [
    weightQuestion(now),
    calories
      ? { id: 'training-day', once: true, text: `Mam jeść ${calories} kcal dziennie. Czy w dni z treningiem tyle samo?` }
      : { id: 'calories', once: true, text: 'Ile kalorii dziennie mam jeść?' },
    { id: 'whatsapp', once: true, text: 'Nie mam Messengera. Czy możemy kontaktować się przez WhatsApp? Jeśli tak, poproszę o numer telefonu.' }
  ].filter(item => item && !(isReminderDate(asked[item.id]) && (item.once || reminderAge(asked[item.id], now) < ASK_AGAIN_DAYS)));
}

let app = {
  ...sharedActions,
  reportPage: 0, // tydzień w formularzu treningów: 0 = najnowszy, 1 = poprzedni itd.

  init() {
    this.loadData();
    this.fixIds();
    this.prepareForm();
    const addMessage = document.getElementById('dietitian-add-message');
    addMessage.addEventListener('change', () => {
      const message = document.getElementById('dietitian-message');
      message.classList.toggle('hidden', !addMessage.checked);
      if (addMessage.checked) message.focus();
      this.renderQuestions();
    });
    document.getElementById('dietitian-message').addEventListener('input', () => this.renderQuestions());
    document.getElementById('dietitian-weeks').addEventListener('change', event => this.saveReportWeek(event.target.closest('[data-week]'), event.target));
    document.getElementById('report-check').addEventListener('click', event => { if (event.target.closest('a')) this.keepForm(); });
    document.getElementById('send-no-address').addEventListener('click', event => { if (event.target.closest('a')) this.keepForm(); });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (document.getElementById('send-dialog').classList.contains('open')) this.closeDialog('send-dialog');
      else this.closePreview();
    });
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

  // Wiadomości aplikacja nie zapisuje.
  prepareForm() {
    document.getElementById('dietitian-add-message').checked = false;
    document.getElementById('dietitian-message').value = '';
    document.getElementById('dietitian-message').classList.add('hidden');
    this.reportPage = 0;
    this.refresh();
  },

  // Tydzień 0 raportu: start pomiarów z „Moich danych”, a bez niego najstarszy pomiar.
  reportStart() {
    return this.startDate() || dietFirstDay(this.circumferences, this.weights);
  },

  // Po synchronizacji: nowe dane, ale bez zmiany tego, co właśnie się wpisuje.
  refresh() {
    if (!document.getElementById('dietitian-weeks').contains(document.activeElement)) this.renderReportWeeks();
    renderReminders(); // send-reminder.js
    if (document.getElementById('report-preview').classList.contains('open')) this.renderPreview();
  },

  // ---------- Podgląd przed wysłaniem ----------

  showPreview(event) {
    event?.preventDefault();
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const blocked = this.renderPreview();
    if (!blocked) this.markSent(); // bez obowiązkowych treningów raport nie wyjdzie, więc przypomnienie zostaje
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
      start: this.reportStart(), weeks: this.reportWeeks(), weights: this.weights, circumferences: this.circumferences,
      trainings: this.trainings, summaries: this.summaries, notes: this.notes, profile: readProfile(), person: this.reportPerson()
    });
    const blocked = items.some(item => item.state === 'required');
    const missing = blocked || items.some(item => item.state === 'missing');
    const summary = document.getElementById('report-check-summary');
    summary.textContent = blocked ? 'Najpierw uzupełnij treningi, są obowiązkowe. Jeśli w którymś tygodniu ich nie było, zaznacz „Bez treningów”.' : missing ? 'Czegoś brakuje. Możesz to uzupełnić albo wysłać raport tak, jak jest.' : 'Raport jest kompletny, możesz go wysłać.';
    summary.classList.toggle('is-done', !missing);
    document.querySelectorAll('#report-preview .dialog-actions button:not(.report-back)').forEach(button => { button.disabled = blocked; });
    const action = target => !target ? ''
      : target.startsWith('notes-') ? `<a href="app-measurements.html#${target}">zaznacz</a>`
      : target === 'profile' ? '<a href="app-settings.html#profile">uzupełnij</a>'
      : CHECK_PAGES.includes(target) ? `<a href="app-measurements.html#${target}">uzupełnij</a>`
      : '<button type="button" data-click="app.fixTrainings()">uzupełnij</button>';
    document.getElementById('report-check').innerHTML = items.map(({ state, text, target }) => `
      <li class="is-${state}"><span class="report-mark" role="img" aria-label="${CHECK_MARKS[state][1]}">${CHECK_MARKS[state][0]}</span><span>${text}</span>${action(target)}</li>`).join('');
    document.getElementById('report-table').innerHTML = dietitianTableHtml(this.dietitianSheet());
    this.renderQuestions();
    return blocked;
  },

  // Treść wiadomości, która pójdzie w e-mailu.
  reportMessage() {
    return document.getElementById('dietitian-add-message').checked ? document.getElementById('dietitian-message').value.trim() : '';
  },

  // Tylko pytania, których jeszcze nie ma w wiadomości i które się w niej zmieszczą.
  renderQuestions() {
    const message = this.reportMessage();
    const room = document.getElementById('dietitian-message').maxLength - message.length - 2;
    const questions = reportQuestions().filter(({ text }) => !message.includes(text) && text.length <= room);
    const health = healthMessage();
    const isHealthOffered = health && !message.includes(HEALTH_MESSAGE_TITLE) && health.length <= room;
    document.getElementById('report-questions').innerHTML = (isHealthOffered
      ? '<p>Czy chcesz załączyć informacje zdrowotne z aplikacji? Zobaczysz je w wiadomości i możesz usunąć to, czego nie chcesz wysłać.</p><button type="button" data-click="app.addHealth()">Tak, dodaj do wiadomości</button>' : '') + (questions.length
      ? `<p>Możesz też zapytać (kliknij, żeby dodać do wiadomości):</p>${questions.map(({ id, text }) => `<button type="button" data-click="app.addQuestion('${id}')">+ ${escapeHtml(text)}</button>`).join('')}` : '');
  },

  addQuestion(id) {
    const question = reportQuestions().find(item => item.id === id);
    if (question) this.addToMessage(question.text);
  },

  addHealth() {
    const text = healthMessage();
    if (text) this.addToMessage(text);
  },

  addToMessage(text) {
    const message = document.getElementById('dietitian-message');
    const now = this.reportMessage();
    const isList = [now, text].some(part => part.includes(HEALTH_MESSAGE_TITLE)); // lista oddzielona pustym wierszem
    message.value = [now, text].filter(Boolean).join(isList ? '\n\n' : '\n');
    document.getElementById('dietitian-add-message').checked = true;
    message.classList.remove('hidden');
    this.renderQuestions();
    message.focus();
  },

  // Najnowszy tydzień do uzupełnienia, także ten, którego akurat nie widać.
  fixTrainings() {
    this.closePreview();
    const weeks = this.reportWeeks().reverse();
    const index = [week => this.isTrainingMissing(week), week => this.isPartial(week)].map(test => weeks.findIndex(test)).find(i => i >= 0);
    this.reportPage = index || 0;
    this.renderReportWeeks();
    const week = ['.is-missing', '.is-partial', ''].map(state => document.querySelector(`#dietitian-weeks .report-week${state}`)).find(Boolean);
    const field = week?.querySelector('input');
    field?.scrollIntoView({ block: 'center' });
    field?.focus();
  },

  // Przejście do Pomiarów albo Ustawień nie może skasować wpisanej wiadomości.
  keepForm() {
    sessionStorage.setItem(REPORT_DRAFT_KEY, JSON.stringify({ add: document.getElementById('dietitian-add-message').checked, message: document.getElementById('dietitian-message').value }));
  },

  restoreForm() {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(REPORT_DRAFT_KEY)); } catch { /* uszkodzony zapis: pusta wiadomość */ }
    sessionStorage.removeItem(REPORT_DRAFT_KEY);
    if (!saved) return false;
    document.getElementById('dietitian-add-message').checked = Boolean(saved.add);
    document.getElementById('dietitian-message').value = saved.message || '';
    document.getElementById('dietitian-message').classList.toggle('hidden', !saved.add);
    this.refresh();
    return true;
  },

  // Zapamiętuje dzisiejszą wysyłkę: przypomnienie znika i wróci za 2 tygodnie.
  markSent() {
    const today = dayKey(new Date());
    const before = readProfile()?.sentDate || '';
    if (before !== today) sessionStorage.setItem(SENT_BEFORE_KEY, before);
    saveProfile(cleanProfile({ ...readProfile(), sentDate: today }));
    renderReminders();
  },

  // Tygodnie z tabeli dietetyka (jej pierwszy tydzień to ten po pomiarze początkowym), po kolei.
  // Od poniedziałku do środy bieżący tydzień dopiero się zaczął, więc go pomijamy.
  reportWeeks(today = dayKey(new Date())) {
    const from = this.reportStart();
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
      <div class="report-week ${this.isTrainingMissing(week) ? 'is-missing' : ''} ${this.isPartial(week) ? 'is-partial' : ''}" data-week="${week}" role="group" aria-label="Tydzień ${weeks.indexOf(week) + 1} (${short(week)}–${short(dietAddDays(week, 6))})">
        <strong class="week-name">Tydzień ${weeks.indexOf(week) + 1} (${short(week)}–${short(dietAddDays(week, 6))})</strong><span class="report-type">typ treningu</span><span>co to było</span><span>ile razy</span><span>minuty</span>
        ${REPORT_TRAININGS.map(type => {
          const { count, minutes, kind } = weekTraining(type, week, this.trainings, this.summaries);
          return `<div class="report-type">${TRAINING_LABELS[type]}</div>${kindInput(type, kind)}${input(type, 'count', count, 'ile razy')}${input(type, 'minutes', minutes, 'razem minut')}<div class="strava-hint" data-hint="${type}" hidden></div>`;
        }).join('')}
        <div class="strava-hint" data-hint="until" hidden></div>
        <label class="report-none"><input type="checkbox" data-none ${isWeekWithoutTraining(week, this.trainings, this.summaries) ? 'checked' : ''} ${hasWeekTraining(week, this.trainings, []) ? 'disabled' : ''} />Bez treningów</label>
      </div>`;
    const lastPage = Math.max(0, weeks.length - 1);
    this.reportPage = Math.min(this.reportPage, lastPage);
    ['prev', 'today', 'next'].forEach(step => { document.getElementById(`report-weeks-${step}`).hidden = !lastPage; });
    document.getElementById('report-weeks-prev').disabled = this.reportPage === lastPage;
    ['today', 'next'].forEach(step => { document.getElementById(`report-weeks-${step}`).disabled = this.reportPage === 0; });
    document.getElementById('dietitian-weeks').innerHTML = weeks.length
      ? form(weeks[lastPage - this.reportPage])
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
    const { first, last } = readReportName();
    return { firstName: first, lastName: last, goal: (GOALS[readProfile()?.goal] || '').toUpperCase() };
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
      start: this.reportStart()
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

  showSendDialog(isDone, title, text) {
    document.getElementById('send-title').textContent = title;
    document.getElementById('send-text').textContent = text;
    document.getElementById('send-no-address').hidden = isDone || Boolean(readDietitianEmail());
    document.getElementById('send-ask').hidden = isDone;
    document.getElementById('send-done').hidden = !isDone;
    document.getElementById('send-dialog').classList.add('open');
    document.getElementById('send-title').focus();
  },

  askToSend() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const email = readDietitianEmail();
    const note = email && isPhoneOrTablet(navigator) ? '\nAdres będzie skopiowany: wklej go w poczcie w polu „Do”.' : '';
    this.showSendDialog(false, 'Na pewno wysłać raport?', `${email ? `Do: ${email}` : 'Do: adres wpiszesz w poczcie'}${note}${this.reportMessage().includes(HEALTH_MESSAGE_TITLE) ? '\nW wiadomości są informacje o Twoim zdrowiu.' : ''}`);
  },

  // Aplikacja nie widzi poczty, więc o wysłaniu wie tylko właścicielka. „Jeszcze nie” przywraca przypomnienie.
  confirmSent(answer) {
    this.closeDialog('send-dialog');
    if (answer === 'yes') {
      const sent = reportQuestions().filter(({ text }) => this.reportMessage().includes(text)).map(({ id }) => [id, dayKey(new Date())]);
      if (sent.length) localStorage.setItem(ASKED_KEY, JSON.stringify({ ...readAsked(), ...Object.fromEntries(sent) }));
      this.markSent();
      this.prepareForm(); // wysłana treść nie może pójść drugi raz
      this.closePreview();
      this.showMessage(`✓ Raport wysłany ${this.formatDate(dayKey(new Date()))}. Następne przypomnienie za 2 tygodnie.`, 'success');
      return;
    }
    const before = sessionStorage.getItem(SENT_BEFORE_KEY);
    if (before !== null) saveProfile(cleanProfile({ ...readProfile(), sentDate: before }));
    renderReminders();
    this.showMessage('Raport czeka na wysłanie. Kliknij „Sprawdź i wyślij”, gdy będziesz gotowa.', 'info');
  },

  // Telefon i iPad: plik idzie prosto do wybranej aplikacji (np. Mail) i nie zapisuje się na urządzeniu.
  // Komputer: strona nie może sama dodać załącznika, więc zapisuje plik i otwiera gotową wiadomość.
  async emailDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const file = this.dietitianFile();
    this.closeDialog('send-dialog');
    const email = readDietitianEmail();
    const name = Object.values(readReportName()).filter(Boolean).join(' ');
    const message = this.reportMessage();
    const title = `Pomiary${name ? ` – ${name}` : ''}`;
    const text = `Dzień dobry,\n\nw załączniku przesyłam moje pomiary.${message ? `\n\n${message}` : ''}${name ? `\n\n${name}` : ''}`;
    if (isPhoneOrTablet(navigator)) {
      if (email) navigator.clipboard?.writeText(email).catch(() => {}); // okno udostępniania nie przyjmuje adresata
      try {
        await navigator.share({ files: [file], title, text });
        this.closePreview();
        this.showSendDialog(true, 'Czy wiadomość została wysłana?', '');
      } catch (error) {
        if (error.name === 'AbortError') return; // zamknięte okno wyboru aplikacji
        this.closePreview();
        this.showMessage('Nie udało się otworzyć poczty. Wyślij pomiary z komputera.', 'error');
      }
      return;
    }
    // Za długa treść idzie przez schowek.
    const isLong = mailLink(email, title, text).length > MAIL_LINK_LIMIT;
    if (isLong) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        this.closePreview();
        this.showMessage('Wiadomość jest za długa, żeby otworzyć ją w poczcie. Skróć ją i spróbuj ponownie.', 'error');
        return;
      }
    }
    const saved = await saveFile(file, file.name);
    this.closePreview();
    this.showSendDialog(true, 'Czy wiadomość została wysłana?', `${saved.text} Dodaj go jako załącznik do otwartej wiadomości i ją wyślij, a potem wróć tutaj.${isLong ? '\nTreść jest długa, więc została skopiowana: wklej ją do wiadomości (Ctrl+V).' : ''}`);
    openMailDraft(email, title, isLong ? '' : text);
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
