// Treningi: wpisy dodane ręcznie. Podgląd ze Stravy jest w strava.js, a zapis danych w measurements-data.js.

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
    renderReminders(); // send-reminder.js
  },

  // Liczba treningów w tym i poprzednim tygodniu oraz średnia z czterech tygodni.
  renderTrainingMetrics() {
    const monday = weekOf(dayKey(new Date())).start;
    const weekStart = back => {
      const date = parseDay(monday);
      date.setDate(date.getDate() - 7 * back);
      return dayKey(date);
    };
    const inWeek = back => this.entriesInWeek(this.trainings, weekStart(back));
    const weights = healthWeights(); // health.js
    const efforts = list => effortGroups(list, item => manualEffort(item, weights)).map(({ label, some }) => `${some.length} × ${label}`).join(', ');
    const month = [0, 1, 2, 3].flatMap(inWeek);
    const tile = (label, list, text) => `
      <div class="metric-tile">
        <span class="metric-label">${label}</span>
        <span class="metric-value">${list.length}</span>
        <span class="metric-sub">${text}</span>
      </div>`;
    document.getElementById('training-metrics').innerHTML = !this.trainings.length ? '' :
      tile('Ten tydzień', inWeek(0), efforts(inWeek(0)) || 'jeszcze bez treningu')
      + tile('Poprzedni tydzień', inWeek(1), efforts(inWeek(1)) || 'bez treningu')
      + tile('Ostatnie 4 tygodnie', month, `średnio ${formatKg(month.length / 4)} na tydzień`);
  },

  renderTrainings() {
    this.renderTrainingMetrics();
    const list = document.getElementById('training-list');
    const sorted = [...this.trainings].sort((a, b) => new Date(b.date) - new Date(a.date));

    const weights = healthWeights();

    list.innerHTML = sorted.map(t => this.renderEntry(t.id, 'Training', `
      <div class="measurement-date">${dayNameHtml(t.date)}</div>
      <div class="measurement-value">${this.escapeHtml(t.description)}${t.minutes ? ` · ${t.minutes} min` : ''}${t.calories > 0 ? ` · ${Number(t.calories)} kcal` : ''}</div>
      ${manualEffort(t, weights) ? `<div class="measurement-meta">${EFFORTS[manualEffort(t, weights)].label}</div>` : ''}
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
      calories: Number(document.getElementById('training-calories').value) || undefined, // puste pole nie trafia do zapisu
      description: document.getElementById('training-description').value.trim(),
      intensity: document.getElementById('training-intensity').value
    };

    if (!confirmSentChange(training.date, this.trainings.find(t => t.id === this.editedId)?.date)) return;
    this.storeEntry(this.trainings, training);
    this.saveData();
    this.render();
    this.closeDialog('training-dialog');
    this.showMessage('Trening zapisany', 'success');
  },

  deleteTraining(id) {
    if (confirmDelete('Usunąć trening?', this.trainings.find(t => t.id === id)?.date)) {
      this.trainings = this.trainings.filter(t => t.id !== id);
      this.saveData();
      this.render();
    }
  }
};
