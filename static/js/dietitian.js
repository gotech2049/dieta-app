// Dla dietetyka: raport z pomiarów i treningów (Excel, PDF, e-mail) oraz przypomnienie o wysłaniu.
// Dane i synchronizacja są w measurements-data.js, a układ tabeli w dietitian-excel.js.

// Komputer: gotowa wiadomość w Gmailu, z adresem, tematem i akapitami. Za długi adres strony Gmail odrzuca.
const MAIL_LINK_LIMIT = 6000;
const mailLink = (address, subject, body) => `https://mail.google.com/mail/?${[['view', 'cm'], ['fs', '1'], ['to', address], ['su', subject], ['body', body.replace(/\n/g, '\r\n')]].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;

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
// from: od tego dnia dane nie były jeszcze w raporcie, wcześniejszych tygodni nie sprawdzamy.
// state: ok, required (bez tego raport nie wyjdzie), missing (warto uzupełnić) albo info (puste pole może być w porządku). target: gdzie to uzupełnić.
function reportCheck({ start, weeks, weights, circumferences, trainings, summaries, notes, profile, person, from = '', today = dayKey(new Date()) }) {
  const items = [];
  const add = (state, text, target) => items.push({ state, text, target });
  const all = [weekOf(start).start, ...weeks];
  const within = (list, week) => list.filter(item => item.date >= start && dietInWeek(item.date, week));
  const inWeeks = numbers => `${numbers.length === 1 ? 'w tygodniu' : 'w tygodniach'} ${weekRanges(numbers, all)}`;
  const emptyWeeks = has => all.map((week, i) => week < from || has(week) ? -1 : i).filter(i => i >= 0);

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
const QUESTIONS_TITLE = 'Moje pytania:';
const QUESTIONS_LIST = /^Moje pytania:(?:\n- .*)*/m;
function healthMessage(health = readHealth()) {
  const lower = text => text.charAt(0).toLowerCase() + text.slice(1);
  const details = {
    other: () => health.name
  };
  const lines = (health?.watch || []).map(problem => [HEALTH_PROBLEMS[problem], problem in details ? details[problem]() : health.meds?.[problem]?.name, problem])
    .filter(([, detail, problem]) => detail || problem !== 'other') // samo „Inne” nic nie mówi
    .map(([label, detail]) => `- ${label}${detail ? `: ${detail}` : ''}`);
  return lines.length ? [HEALTH_MESSAGE_TITLE, ...lines].join('\n') : '';
}

// Samopoczucie z poprzedniego i bieżącego tygodnia, najnowsze na końcu. Do wiadomości trafia dopiero po kliknięciu.
const WELLBEING_TITLE = /^Samopoczucie \d\d\.\d\d/m;
function wellbeingMessages(notes, today = dayKey(new Date())) {
  const short = day => `${day.slice(8)}.${day.slice(5, 7)}`;
  const current = weekOf(today).start;
  return [dietAddDays(current, -7), current].map(week => {
    const note = notes.find(item => dietInWeek(item.date, week));
    const events = note ? noteEvents(note) : [];
    const lines = [(note?.text || '').trim(), ...(events.length ? ['Wydarzenia tygodnia:', ...events.map(event => `- ${event}`)] : [])].filter(Boolean);
    const title = `Samopoczucie ${short(week)}–${short(dietAddDays(week, 6))}:`;
    return { week, title, label: week === current ? 'ten tydzień' : 'poprzedni tydzień', text: lines.length ? [title, ...lines].join('\n') : '' };
  }).filter(item => item.text);
}

// Bez danych ze Stravy i bez nazw chorób i leków.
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

  // ---------- Podgląd przed przekazaniem do poczty ----------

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
    const from = firstUnsentDay();
    const isAllSent = Boolean(from) && !this.reportWeeks().some(week => week >= from);
    const items = isAllSent ? [] : reportCheck({
      from,
      start: this.reportStart(), weeks: this.reportWeeks(), weights: this.weights, circumferences: this.circumferences,
      trainings: this.trainings, summaries: this.summaries, notes: this.notes, profile: readProfile(), person: this.reportPerson()
    });
    const blocked = items.some(item => item.state === 'required');
    const missing = blocked || items.some(item => item.state === 'missing');
    const summary = document.getElementById('report-check-summary');
    summary.textContent = isAllSent ? `Raport jest już przekazany (${this.formatDate(readProfile().sentDate)}), a nowego tygodnia jeszcze nie ma. W razie potrzeby możesz go przekazać jeszcze raz.` : blocked ? 'Najpierw uzupełnij treningi, są obowiązkowe. Jeśli w którymś tygodniu ich nie było, zaznacz „Bez treningów”.' : missing ? 'Czegoś brakuje. Możesz to uzupełnić albo przekazać raport tak, jak jest.' : 'Raport jest kompletny, możesz go przekazać.';
    summary.classList.toggle('is-done', !missing);
    document.querySelectorAll('#report-preview .dialog-actions button:not(.report-back)').forEach(button => { button.disabled = blocked; });
    const sentHint = document.getElementById('report-check-sent');
    sentHint.hidden = !from || isAllSent;
    sentHint.textContent = from ? `Sprawdzane są tygodnie od ${this.formatDate(from)}. Wcześniejsze są już przekazane.` : '';
    const action = target => !target ? ''
      : target.startsWith('notes-') ? `<a href="app-measurements.html#${target}">zaznacz</a>`
      : target === 'profile' ? '<a href="app-settings.html#profile">uzupełnij</a>'
      : CHECK_PAGES.includes(target) ? `<a href="app-measurements.html#${target}">uzupełnij</a>`
      : '<button type="button" data-click="app.fixTrainings()">uzupełnij</button>';
    document.getElementById('report-check').innerHTML = items.map(({ state, text, target }) => `
      <li class="is-${state}"><span class="report-mark" role="img" aria-label="${CHECK_MARKS[state][1]}">${CHECK_MARKS[state][0]}</span><span>${text}</span>${action(target)}</li>`).join('');
    document.getElementById('report-table').innerHTML = dietitianTableHtml(this.dietitianSheet());
    this.renderQuestions();
  },

  // Treść wiadomości, która pójdzie w e-mailu.
  reportMessage() {
    return document.getElementById('dietitian-add-message').checked ? document.getElementById('dietitian-message').value.trim() : '';
  },

  // Trzy osobne punkty, zawsze w tej kolejności. Punkt bez danych się nie pokazuje, a dodany ma znaczek.
  renderQuestions() {
    const message = this.reportMessage();
    const room = document.getElementById('dietitian-message').maxLength - message.length - QUESTIONS_TITLE.length - 5; // z nagłówkiem i odstępami
    const button = (action, label) => `<button type="button" data-click="app.${action}">+ ${escapeHtml(label)}</button>`;
    const added = '<p class="is-added">✓ Dodane do wiadomości</p>';
    const section = (title, content) => content ? `<li><h4>${title}</h4>${content}</li>` : '';

    const weeks = wellbeingMessages(this.notes);
    const missing = weeks.filter(({ title }) => !message.includes(title));
    const fitting = missing.filter(({ text }) => text.length <= room);
    const wellbeing = weeks.length && !missing.length ? added
      : fitting.map(({ week, label }) => button(`addWellbeing('${week}')`, label)).join('') + (fitting.length < missing.length ? '<p>Część opisu jest za długa, żeby zmieścić się w wiadomości.</p>' : '');

    const healthText = healthMessage();
    const health = !healthText ? '' : message.includes(HEALTH_MESSAGE_TITLE) ? added
      : healthText.length <= room ? '<p>Czy chcesz załączyć informacje zdrowotne z aplikacji?</p><button type="button" data-click="app.addHealth()">Tak, dodaj do wiadomości</button>' : '';

    const all = reportQuestions();
    const left = all.filter(({ text }) => !message.includes(text));
    const questions = all.length && !left.length ? added
      : left.filter(({ text }) => text.length <= room).map(({ id, text }) => button(`addQuestion('${id}')`, text)).join('');

    const sections = section('Samopoczucie', wellbeing) + section('Informacje zdrowotne', health) + section('Pytania do dietetyka', questions);
    document.getElementById('report-questions').innerHTML = sections ? `<p>Kliknij, co dodać do wiadomości. Potem możesz to zmienić albo usunąć.</p><ol>${sections}</ol>` : '';
  },

  addWellbeing(week) {
    const weeks = wellbeingMessages(this.notes);
    const item = weeks.find(entry => entry.week === week);
    if (item) this.addToMessage(item.text, [...weeks.filter(entry => entry.week > week).map(({ title }) => title), HEALTH_MESSAGE_TITLE, QUESTIONS_TITLE]);
  },

  addHealth() {
    const text = healthMessage();
    if (text) this.addToMessage(text, [QUESTIONS_TITLE]);
  },

  addQuestion(id) {
    const question = reportQuestions().find(item => item.id === id);
    if (!question) return;
    const now = this.reportMessage();
    const list = now.match(QUESTIONS_LIST)?.[0];
    if (list) this.setMessage(now.replace(list, () => `${list}\n- ${question.text}`));
    else this.addToMessage(`${QUESTIONS_TITLE}\n- ${question.text}`);
  },

  // Każda część to osobny akapit. later = nagłówki części, które mają zostać pod nią, niezależnie od kolejności klikania.
  addToMessage(text, later = []) {
    const now = this.reportMessage();
    const places = later.map(title => now.indexOf(title)).filter(place => place >= 0);
    const place = places.length ? Math.min(...places) : now.length;
    this.setMessage([now.slice(0, place).trim(), text, now.slice(place)].filter(Boolean).join('\n\n'));
  },

  setMessage(text) {
    const message = document.getElementById('dietitian-message');
    message.value = text;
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

  // Raport przekazany do poczty liczy się jako dzisiejsza wysyłka: przypomnienie znika i wróci za 2 tygodnie.
  markSent() {
    const today = dayKey(new Date());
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
    const name = week => `Tydzień ${weeks.indexOf(week) + 1} (${short(week)}\u2060–\u2060${short(dietAddDays(week, 6))})`; // daty nie łamią się na telefonie
    const form = week => `
      <div class="report-week ${this.isTrainingMissing(week) ? 'is-missing' : ''} ${this.isPartial(week) ? 'is-partial' : ''}" data-week="${week}" role="group" aria-label="${name(week)}">
        <span class="report-type">typ treningu</span><span>co to było</span><span>ile razy</span><span>minuty</span>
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
    document.getElementById('report-week-name').textContent = weeks.length ? name(weeks[lastPage - this.reportPage]) : '';
    document.getElementById('dietitian-weeks').innerHTML = weeks.length
      ? form(weeks[lastPage - this.reportPage])
      : '<p>Treningi wpiszesz od tygodnia 1, czyli od poniedziałku po starcie.</p>';
    const isSent = Boolean(weeks.length) && isSentWeek(weeks[lastPage - this.reportPage]);
    document.getElementById('report-week-sent').hidden = !isSent;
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
    return !isSentWeek(week) && !hasWeekTraining(week, this.trainings, this.summaries) && !isWeekWithoutTraining(week, this.trainings, this.summaries) && dietAddDays(week, 6) < dayKey(new Date());
  },

  isPartial(week) {
    return !isSentWeek(week) && isTrainingPartial(week, this.trainings, this.summaries);
  },

  // Zapisuje się od razu po zmianie pola. Treningów dodanych ręcznie nie da się tu odjąć.
  // „Bez treningów” i liczby wykluczają się: liczy się to, co zmieniono ostatnio.
  saveReportWeek(element, changed) {
    if (!element) return;
    const week = element.dataset.week;
    // Jedno pytanie na tydzień, a nie przy każdym polu.
    if (this.confirmedWeek !== week) {
      if (!confirmSentChange(week)) return this.renderReportWeeks();
      this.confirmedWeek = week;
    }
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

  // Zdrowie i samopoczucie: przypominamy o nich przed wysłaniem i nie wpisujemy ich do adresu strony (zostałyby w historii przeglądarki).
  privateParts() {
    const message = this.reportMessage();
    return [message.includes(HEALTH_MESSAGE_TITLE) && 'zdrowiu', WELLBEING_TITLE.test(message) && 'samopoczuciu'].filter(Boolean).join(' i ');
  },

  showSendDialog(isDone, title, text, link = '') {
    const open = document.getElementById('send-open');
    if (link) open.href = link;
    else open.removeAttribute('href');
    open.hidden = !link;
    document.getElementById('send-title').textContent = title;
    document.getElementById('send-text').textContent = text;
    document.getElementById('send-no-address').hidden = isDone || Boolean(readDietitianEmail());
    document.getElementById('send-ask').hidden = isDone;
    document.getElementById('send-preview').hidden = isDone;
    document.getElementById('send-done').hidden = !isDone;
    document.getElementById('send-dialog').classList.add('open');
    document.getElementById('send-title').focus();
  },

  // Temat i cała treść e-maila: te same w podglądzie i w poczcie.
  mailContent() {
    const name = Object.values(readReportName()).filter(Boolean).join(' ');
    const message = this.reportMessage();
    return {
      title: `Pomiary${name ? ` – ${name}` : ''}`,
      text: `Dzień dobry,\n\nw załączniku przesyłam moje pomiary.${message ? `\n\n${message}` : ''}${name ? `\n\n${name}` : ''}`
    };
  },

  askToSend() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const email = readDietitianEmail();
    const { title, text } = this.mailContent();
    document.getElementById('send-preview').textContent = `Temat: ${title}\n\n${text}`;
    const note = email && isPhoneOrTablet(navigator) ? '\nAdres będzie skopiowany: wklej go w poczcie w polu „Do”.' : '';
    this.showSendDialog(false, 'Przekazać raport do poczty?', `${email ? `Do: ${email}` : 'Do: adres wpiszesz w poczcie'}${note}${this.privateParts() ? `\nW wiadomości są informacje o Twoim ${this.privateParts()}.` : ''}`);
  },

  // Aplikacja tylko przekazuje raport do poczty, wysyła go właścicielka. Przekazana treść jest już w poczcie, więc tu znika.
  finishHandover() {
    this.closeDialog('send-dialog');
    const passed = reportQuestions().filter(({ text }) => this.reportMessage().includes(text)).map(({ id }) => [id, dayKey(new Date())]);
    if (passed.length) localStorage.setItem(ASKED_KEY, JSON.stringify({ ...readAsked(), ...Object.fromEntries(passed) }));
    this.markSent();
    this.prepareForm();
    this.closePreview();
    this.showMessage('✓ Raport przekazany do poczty. Następny raport za 2 tygodnie.', 'success');
  },

  // Telefon i iPad: plik idzie prosto do wybranej aplikacji (np. Mail) i nie zapisuje się na urządzeniu.
  // Komputer: strona nie może sama dodać załącznika, więc zapisuje plik i otwiera gotową wiadomość w Gmailu.
  async emailDietitian() {
    if (!document.getElementById('dietitian-form').reportValidity()) return;
    const file = this.dietitianFile();
    this.closeDialog('send-dialog');
    const email = readDietitianEmail();
    const { title, text } = this.mailContent();
    if (isPhoneOrTablet(navigator)) {
      if (email) navigator.clipboard?.writeText(email).catch(() => {}); // okno udostępniania nie przyjmuje adresata
      try {
        await navigator.share({ files: [file], title, text });
        this.finishHandover();
      } catch (error) {
        if (error.name === 'AbortError') return; // zamknięte okno wyboru aplikacji
        this.closePreview();
        this.showMessage('Nie udało się otworzyć poczty. Przekaż raport z komputera.', 'error');
      }
      return;
    }
    // Za długa treść oraz zdrowie i samopoczucie idą przez schowek.
    const isPasted = Boolean(this.privateParts()) || mailLink(email, title, text).length > MAIL_LINK_LIMIT;
    if (isPasted) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        this.closePreview();
        this.showMessage('Nie udało się skopiować treści wiadomości, więc nic nie zostało otwarte. Spróbuj ponownie.', 'error');
        return;
      }
    }
    const saved = await saveFile(file, file.name);
    this.closePreview();
    this.showSendDialog(true, 'Raport przekazany do Gmaila', `${isPasted ? 'Treść jest skopiowana: kliknij w Gmailu puste pole wiadomości i ją wklej (Ctrl+V).\n' : ''}${saved.text} Dodaj go jako załącznik do otwartej wiadomości i wyślij ją w Gmailu.`, mailLink(email, title, isPasted ? '' : text));
    document.getElementById('send-open').click(); // zablokowaną kartę można otworzyć tym samym odnośnikiem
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
