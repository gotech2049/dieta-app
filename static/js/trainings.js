// Treningi: wpisy dodane ręcznie. Podgląd ze Stravy jest w strava.js, a zapis danych w measurements-data.js.

const DAILY_MINUTES = 30;

// Starsze wpisy nie mają osobnego pola z czasem, więc czytamy go z opisu: „Bieganie 30 min”, „1 godz. 15 min”, „1,5 h” albo sama liczba. 0 = nie podano.
function minutesFromText(text) {
  const number = match => match ? Number(match[1].replace(',', '.')) : 0;
  const minutes = number(/(\d+(?:[.,]\d+)?)\s*min/i.exec(text)) + 60 * number(/(\d+(?:[.,]\d+)?)\s*(?:godz|h(?![a-ząćęłńóśźż]))/i.exec(text));
  return Math.min(1440, Math.round(minutes || number(/^\s*(\d+)\s*$/.exec(text))));
}

const trainingMinutes = item => item.minutes || minutesFromText(item.description);

// Alert, gdy dzisiaj jest mniej niż 30 minut ruchu, razem ze spacerami. Pusty tekst = wystarczy albo nie ma skąd wiedzieć.
// copy: kopia ze Stravy albo null. Automat pobiera ją dwa razy dziennie, więc alert mówi, z kiedy są dane.
function activityAlert({ trainings, copy, today = dayKey(new Date()) }) {
  if (!copy && !trainings.length) return '';
  const manual = trainings.filter(item => item.date === today).map(trainingMinutes);
  const synced = copy ? mergeStravaDuplicates(copy.activities).filter(item => item.date === today) : [];
  const minutes = Math.round(sumOf(synced, 'seconds') / 60) + manual.reduce((sum, value) => sum + value, 0);
  if (minutes >= DAILY_MINUTES) return '';
  const fetched = copy && new Date(copy.fetchedAt);
  return [
    `Dziś masz ${minutes} z ${DAILY_MINUTES} minut ruchu. Brakuje ${DAILY_MINUTES - minutes} min, wystarczy na przykład spacer.`,
    manual.includes(0) ? 'Dzisiejszy wpis ręczny nie ma podanego czasu. Kliknij przy nim „popraw” i wpisz minuty.' : '',
    !copy ? '' : dayKey(fetched) === today
      ? `Dane ze Stravy są z godz. ${fetched.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}, późniejszy ruch doliczy się po następnym pobraniu.`
      : 'Dzisiejszych danych ze Stravy jeszcze nie ma, pobierają się po południu i przed północą.'
  ].filter(Boolean).join(' ');
}

let app = {
  ...sharedActions,

  init() {
    this.loadData();
    this.fixIds();
    this.render();
    // Zapis w drugiej karcie: wczytaj go, żeby następny zapis stąd nie usunął tamtego wpisu.
    window.addEventListener('storage', () => {
      this.loadData();
      this.render();
    });
  },

  refresh() {
    this.render();
  },

  render() {
    this.renderTrainings();
    this.renderActivityAlert();
  },

  renderActivityAlert() {
    const alert = document.getElementById('activity-alert');
    alert.textContent = activityAlert({ trainings: this.trainings, copy: strava.read() });
    alert.hidden = !alert.textContent;
  },

  // Liczba treningów w tym i poprzednim tygodniu oraz średnia z czterech tygodni.
  renderTrainingMetrics() {
    const monday = weekOf(dayKey(new Date())).start;
    const weekStart = back => {
      const date = parseDay(monday);
      date.setDate(date.getDate() - 7 * back);
      return dayKey(date);
    };
    const inWeek = back => this.entriesInWeek(this.trainings, weekStart(back)).filter(t => !isWalk(t.type));
    const walks = [0, 1].map(back => this.entriesInWeek(this.trainings, weekStart(back)).filter(t => isWalk(t.type)));
    const kinds = list => Object.entries(TRAINING_LABELS)
      .map(([type, label]) => [list.filter(t => (Object.hasOwn(TRAINING_LABELS, t.type) ? t.type : 'other') === type).length, label])
      .filter(([count]) => count).map(([count, label]) => `${count} × ${label}`).join(', ');
    const month = [0, 1, 2, 3].flatMap(inWeek);
    const tile = (label, list, text) => `
      <div class="metric-tile">
        <span class="metric-label">${label}</span>
        <span class="metric-value">${list.length}</span>
        <span class="metric-sub">${text}</span>
      </div>`;
    document.getElementById('training-metrics').innerHTML = !this.trainings.length ? '' :
      tile('Ten tydzień', inWeek(0), kinds(inWeek(0)) || 'jeszcze bez treningu')
      + tile('Poprzedni tydzień', inWeek(1), kinds(inWeek(1)) || 'bez treningu')
      + tile('Ostatnie 4 tygodnie', month, `średnio ${formatKg(month.length / 4)} na tydzień`)
      + (walks.flat().length ? tile('Spacery w tym tygodniu', walks[0], `poprzednio: ${walks[1].length}`) : '');
  },

  renderTrainings() {
    this.renderTrainingMetrics();
    const list = document.getElementById('training-list');
    const sorted = [...this.trainings].sort((a, b) => new Date(b.date) - new Date(a.date));

    const typeIcons = { cardio: '🏃', strength: '💪', interval: '⏱️', flexibility: '🧘', sport: '⚽', other: '✨', walk: '🚶' };

    list.innerHTML = sorted.map(t => this.renderEntry(t.id, 'Training', `
      <div class="measurement-date">${this.formatDate(t.date)}</div>
      <div class="measurement-value">${typeIcons[t.type] || '•'} ${this.escapeHtml(t.description)}${t.minutes ? ` · ${t.minutes} min` : ''}</div>
      ${INTENSITY_LABELS[t.intensity] ? `<div class="measurement-meta">intensywność ${INTENSITY_LABELS[t.intensity]}</div>` : ''}
    `)).join('');
  },

  showTrainingDialog(id) {
    const training = this.trainings.find(t => t.id === id);
    this.openEntryDialog('training', training, ['Dodaj trening', 'Popraw trening']);
    if (training) document.getElementById('training-minutes').value = trainingMinutes(training) || '';
  },

  saveTraining(event) {
    event.preventDefault();

    const training = {
      id: this.newId('t'),
      date: document.getElementById('training-date').value,
      type: document.getElementById('training-type').value,
      minutes: Number(document.getElementById('training-minutes').value),
      description: document.getElementById('training-description').value.trim(),
      intensity: document.getElementById('training-intensity').value
    };

    this.storeEntry(this.trainings, training);
    this.saveData();
    this.render();
    this.closeDialog('training-dialog');
    this.showMessage('Trening zapisany', 'success');
  },

  deleteTraining(id) {
    if (confirm('Usunąć trening?')) {
      this.trainings = this.trainings.filter(t => t.id !== id);
      this.saveData();
      this.render();
    }
  }
};
