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
// Bieżący tydzień jeszcze trwa, a czego w ogóle nie mierzono, tego nie brakuje.
function missingWeeksNote({ weeks, weights, circumferences, today = dayKey(new Date()) }) {
  const kinds = [['wagi', weights], ['obwodów', circumferences]].filter(([, list]) => list.length);
  const groups = [];
  weeks.forEach((week, i) => {
    if (dietAddDays(week, 6) >= today) return;
    const missing = kinds.filter(([, list]) => !list.some(item => dietInWeek(item.date, week))).map(([name]) => name).join(' i ');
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

let app = {
  ...sharedActions,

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
    document.getElementById('dietitian-weeks').addEventListener('change', event => this.saveReportWeek(event.target.closest('[data-week]')));
    document.getElementById('dietitian-start').addEventListener('change', event => {
      event.target.dataset.chosen = 'yes';
      this.renderReportWeeks();
      this.renderGapsNote();
    });
    document.getElementById('dietitian-goal').addEventListener('change', event => { event.target.dataset.chosen = 'yes'; });
    ['first', 'last', 'remember'].forEach(name => document.getElementById(`dietitian-${name}`).addEventListener('input', () => this.saveName()));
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
  },

  gapsNote() {
    return missingWeeksNote({ weeks: this.reportWeeks(), weights: this.weights, circumferences: this.circumferences });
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
    const wasOpen = document.querySelector('#dietitian-weeks details')?.open;
    const short = day => parseDay(day).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
    const input = (type, field, value, label) => `<input type="number" inputmode="numeric" min="0" max="${REPORT_LIMITS[field]}" step="1" data-type="${type}" data-field="${field}" value="${value || ''}" aria-label="${TRAINING_LABELS[type]}, ${label}" />`;
    const form = week => `
      <div class="report-week" data-week="${week}" role="group" aria-label="Tydzień ${short(week)}–${short(dietAddDays(week, 6))}">
        <strong>${short(week)}–${short(dietAddDays(week, 6))}</strong><span>ile razy</span><span>minuty</span>
        ${REPORT_TRAININGS.map(type => {
          const { count, minutes } = weekTraining(type, week, this.trainings, this.summaries);
          return `<div>${type === 'sport' ? 'zajęcia' : TRAINING_LABELS[type]}</div>${input(type, 'count', count, 'ile razy')}${input(type, 'minutes', minutes, 'razem minut')}`;
        }).join('')}
      </div>`;
    const weeks = this.reportWeeks();
    const older = weeks.slice(0, -REPORT_WEEKS);
    document.getElementById('dietitian-weeks').innerHTML = weeks.length
      ? `<div class="report-weeks">${weeks.slice(-REPORT_WEEKS).map(form).join('')}</div>
        ${older.length ? `<details ${wasOpen ? 'open' : ''}><summary>Starsze tygodnie (${older.length})</summary><div class="report-weeks">${older.reverse().map(form).join('')}</div></details>` : ''}`
      : '<p>Pierwszy tydzień w tabeli zaczyna się w poniedziałek po starcie pomiarów.</p>';
  },

  // Zapisuje się od razu po zmianie pola. Treningów dodanych ręcznie nie da się tu odjąć.
  saveReportWeek(element) {
    if (!element) return;
    const week = element.dataset.week;
    const added = type => weekTraining(type, week, this.trainings, []).count;
    const fields = {};
    element.querySelectorAll('input').forEach(input => {
      const { type, field } = input.dataset;
      fields[type] ||= {};
      if (field === 'count' && input.validity.valid && Number(input.value) < added(type)) input.value = added(type);
      fields[type][field] = input.validity.valid ? Number(input.value) : 0;
    });
    // Sama liczba wynikająca z wpisów ręcznych nie wymaga zapisu.
    const typed = REPORT_TRAININGS.some(type => fields[type].minutes || fields[type].count > added(type));
    const entry = typed ? MEASUREMENT_CLEANERS.summaries({ date: week, ...fields }) : null;
    this.summaries = this.summaries.filter(item => item.date !== week);
    // Stały identyfikator: ten sam tydzień na dwóch urządzeniach to jeden wpis.
    if (entry) this.summaries.push({ id: `s_${week.replace(/-/g, '')}`, date: week, ...entry });
    this.saveData();
  },

  // Tabela w układzie arkusza dietetyka. Imię i nazwisko nie są nigdzie zapisywane.
  dietitianSheet() {
    const field = name => document.getElementById(`dietitian-${name}`).value.trim();
    return buildDietitianSheet({
      circumferences: this.circumferences,
      weights: this.weights,
      trainings: this.trainings,
      notes: this.notes,
      summaries: this.summaries,
      profile: readProfile(),
      person: { firstName: field('first'), lastName: field('last'), goal: field('goal') },
      start: field('start')
    });
  },

  dietitianFile() {
    return new File([buildDietitianXlsx(this.dietitianSheet())], `monitorowanie-postepow-${dayKey(new Date())}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  },

  async saveDietitianExcel(event) {
    event.preventDefault();
    if (isPhoneOrTablet(navigator)) return this.emailDietitian(); // Enter w formularzu
    const file = this.dietitianFile();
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
        this.markSent();
      } catch (error) {
        if (error.name === 'AbortError') return; // zamknięte okno wyboru aplikacji
        this.showMessage('Nie udało się otworzyć poczty. Wyślij pomiary z komputera.', 'error');
      }
      return;
    }
    const saved = await saveFile(file, file.name);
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
